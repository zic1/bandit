/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { showNotification } from "@api/Notifications";
import {
    BanditChannelInfo,
    BanditDeleteMessageResult,
    BanditMessageCreateEvent,
    BanditPluginEventMap,
    BanditPluginEventName,
    BanditPluginRuntimeAdapter
} from "@bandit/api/sdk";
import { BANDIT_PALETTE } from "@bandit/core/constants";
import { createBanditLogger } from "@bandit/core/logger";
import { ChannelStore, FluxDispatcher, RestAPI, UserStore } from "@webpack/common";

const logger = createBanditLogger("DiscordBridge");

const DM_CHANNEL_TYPES = new Set([1, 3]);

function mapMessageCreatePayload(raw: any): BanditMessageCreateEvent | null {
    const msg = raw?.message;
    if (!msg?.id || !msg?.channel_id || !msg?.author?.id) return null;

    const ts = msg.timestamp ? Date.parse(msg.timestamp) : Date.now();
    return {
        id: String(msg.id),
        channelId: String(msg.channel_id),
        guildId: raw.guildId ? String(raw.guildId) : msg.guild_id ? String(msg.guild_id) : null,
        authorId: String(msg.author.id),
        content: typeof msg.content === "string" ? msg.content : "",
        pinned: Boolean(msg.pinned),
        hasAttachments: Array.isArray(msg.attachments) && msg.attachments.length > 0,
        timestamp: Number.isFinite(ts) ? ts : Date.now()
    };
}

/**
 * Creates the live Discord runtime adapter backing Bandit's native plugin SDK.
 */
export function createDiscordRuntimeAdapter(): BanditPluginRuntimeAdapter {
    return {
        showNotification(options) {
            showNotification({
                title: options.title,
                body: options.body,
                color: options.color ?? BANDIT_PALETTE.accentGold
            });
        },

        subscribeEvent<E extends BanditPluginEventName>(
            eventName: E,
            handler: (payload: BanditPluginEventMap[E]) => void
        ) {
            if (!FluxDispatcher) {
                logger.warn(`FluxDispatcher unavailable while subscribing to ${eventName}`);
                return () => { };
            }

            if (eventName === "message:create") {
                const listener = (raw: any) => {
                    const mapped = mapMessageCreatePayload(raw);
                    if (mapped) handler(mapped as BanditPluginEventMap[E]);
                };
                FluxDispatcher.subscribe("MESSAGE_CREATE", listener);
                return () => FluxDispatcher.unsubscribe("MESSAGE_CREATE", listener);
            }

            const listener = (raw: any) => {
                if (!raw?.id || !raw?.channelId) return;
                handler({
                    id: String(raw.id),
                    channelId: String(raw.channelId)
                } as BanditPluginEventMap[E]);
            };
            FluxDispatcher.subscribe("MESSAGE_DELETE", listener);
            return () => FluxDispatcher.unsubscribe("MESSAGE_DELETE", listener);
        },

        getCurrentUserId() {
            return UserStore?.getCurrentUser?.()?.id ?? null;
        },

        getChannel(channelId): BanditChannelInfo | null {
            const channel = ChannelStore?.getChannel?.(channelId);
            if (!channel) return null;

            return {
                id: String(channel.id),
                name: channel.name || "Direct Message",
                guildId: channel.guild_id ? String(channel.guild_id) : null,
                isDm: DM_CHANNEL_TYPES.has(channel.type) || !channel.guild_id
            };
        },

        async deleteOwnMessage(channelId, messageId, authorId): Promise<BanditDeleteMessageResult> {
            const currentUserId = UserStore?.getCurrentUser?.()?.id;
            if (!currentUserId || currentUserId !== authorId) {
                return {
                    ok: false,
                    status: 403,
                    error: "Refused to delete message not authored by the current user."
                };
            }

            try {
                await RestAPI.del({
                    url: `/channels/${channelId}/messages/${messageId}`
                });
                return { ok: true, status: 204 };
            } catch (err: any) {
                const status = typeof err?.status === "number" ? err.status : undefined;
                const retryAfterSec = Number(err?.body?.retry_after ?? err?.retry_after);
                const retryAfterMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
                    ? Math.ceil(retryAfterSec * 1000)
                    : undefined;

                return {
                    ok: false,
                    status,
                    retryAfterMs,
                    error: err?.body?.message || err?.message || String(err)
                };
            }
        }
    };
}
