/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { showNotification } from "@api/Notifications";
import {
    BanditAttachmentRef,
    BanditChannelInfo,
    BanditDeleteMessageResult,
    BanditFetchHistoryResult,
    BanditGuildInfo,
    BanditHistoryMessage,
    BanditMessageCreateEvent,
    BanditPluginEventMap,
    BanditPluginEventName,
    BanditPluginRuntimeAdapter
} from "@bandit/api/sdk";
import { BANDIT_PALETTE } from "@bandit/core/constants";
import { createBanditLogger } from "@bandit/core/logger";
import { parseRetryAfterMs } from "@bandit/services/rateLimit";
import {
    ChannelStore,
    FluxDispatcher,
    GuildChannelStore,
    GuildStore,
    PermissionsBits,
    PermissionStore,
    RestAPI,
    UserStore
} from "@webpack/common";

const logger = createBanditLogger("DiscordBridge");

const DM_CHANNEL_TYPES = new Set([1, 3]);
// Text, Announcement, Public/Private/Announcement Threads, Voice/Stage text chat
const MESSAGEABLE_GUILD_CHANNEL_TYPES = new Set([0, 2, 5, 10, 11, 12, 13]);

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

function mapHistoryMessage(raw: any, guildId: string | null): BanditHistoryMessage | null {
    if (!raw?.id || !raw?.channel_id || !raw?.author?.id) return null;

    const ts = raw.timestamp ? Date.parse(raw.timestamp) : Date.now();
    const attachments: BanditAttachmentRef[] = Array.isArray(raw.attachments)
        ? raw.attachments
            .filter((att: any) => att?.id && att?.url)
            .map((att: any) => ({
                id: String(att.id),
                filename: String(att.filename ?? "attachment"),
                url: String(att.url),
                contentType: typeof att.content_type === "string" ? att.content_type : undefined,
                size: typeof att.size === "number" ? att.size : undefined
            }))
        : [];

    return {
        id: String(raw.id),
        channelId: String(raw.channel_id),
        guildId,
        authorId: String(raw.author.id),
        authorUsername: typeof raw.author.username === "string" ? raw.author.username : undefined,
        content: typeof raw.content === "string" ? raw.content : "",
        timestamp: Number.isFinite(ts) ? ts : Date.now(),
        type: typeof raw.type === "number" ? raw.type : 0,
        pinned: Boolean(raw.pinned),
        attachments
    };
}

function resolveDmLabel(channel: any): string {
    if (channel?.name && typeof channel.name === "string" && channel.name.trim()) {
        return channel.name.trim();
    }

    const recipients: string[] = Array.isArray(channel?.recipients) ? channel.recipients : [];
    const names = recipients
        .map(id => {
            const user = UserStore?.getUser?.(id);
            return user?.globalName || user?.username || `User ${id}`;
        })
        .filter(Boolean);

    if (names.length > 0) {
        return channel.type === 3 ? `Group: ${names.join(", ")}` : `@${names[0]}`;
    }

    return `DM (${channel?.id ?? "unknown"})`;
}

function mapChannelInfo(channel: any): BanditChannelInfo {
    const isDm = DM_CHANNEL_TYPES.has(channel.type) || !channel.guild_id;
    const guildId = channel.guild_id ? String(channel.guild_id) : null;
    const guild = guildId ? GuildStore?.getGuild?.(guildId) : null;

    let accessible = true;
    let inaccessibleReason: string | undefined;

    if (!isDm && PermissionStore?.can && PermissionsBits) {
        const canView = PermissionStore.can(PermissionsBits.VIEW_CHANNEL, channel);
        const canReadHistory = PermissionStore.can(PermissionsBits.READ_MESSAGE_HISTORY, channel);
        if (!canView) {
            accessible = false;
            inaccessibleReason = "Missing View Channel permission.";
        } else if (!canReadHistory) {
            accessible = false;
            inaccessibleReason = "Missing Read Message History permission.";
        }
    }

    return {
        id: String(channel.id),
        name: isDm ? resolveDmLabel(channel) : `#${channel.name || channel.id}`,
        guildId,
        guildName: guild?.name,
        isDm,
        accessible,
        inaccessibleReason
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
            return mapChannelInfo(channel);
        },

        listGuilds(): BanditGuildInfo[] {
            const guilds = GuildStore?.getGuildsArray?.() ?? [];
            return guilds
                .filter(g => Boolean(g?.id))
                .map(g => ({
                    id: String(g.id),
                    name: g.name || String(g.id)
                }))
                .sort((a, b) => a.name.localeCompare(b.name));
        },

        listGuildChannels(guildId): BanditChannelInfo[] {
            const seen = new Map<string, BanditChannelInfo>();

            const guildChannels = GuildChannelStore?.getChannels?.(guildId);
            const selectable = Array.isArray(guildChannels?.SELECTABLE) ? guildChannels.SELECTABLE : [];
            const vocal = Array.isArray(guildChannels?.VOCAL) ? guildChannels.VOCAL : [];
            const threads = ChannelStore?.getAllThreadsForGuild?.(guildId) ?? [];

            for (const entry of [...selectable, ...vocal]) {
                const ch = (entry as any)?.channel;
                if (!ch?.id || !MESSAGEABLE_GUILD_CHANNEL_TYPES.has(ch.type)) continue;
                seen.set(String(ch.id), mapChannelInfo(ch));
            }

            for (const thread of threads) {
                if (!thread?.id || !MESSAGEABLE_GUILD_CHANNEL_TYPES.has(thread.type)) continue;
                if (!seen.has(String(thread.id))) {
                    seen.set(String(thread.id), mapChannelInfo(thread));
                }
            }

            return Array.from(seen.values());
        },

        listDmChannels(): BanditChannelInfo[] {
            const dms = ChannelStore?.getSortedPrivateChannels?.() ?? [];
            return dms
                .filter(ch => Boolean(ch?.id) && DM_CHANNEL_TYPES.has(ch.type))
                .map(ch => mapChannelInfo(ch));
        },

        async fetchHistoryPage(channelId, options = {}): Promise<BanditFetchHistoryResult> {
            const limit = Math.min(100, Math.max(1, options.limit ?? 100));
            const query: Record<string, string | number> = { limit };
            if (options.before) {
                query.before = options.before;
            }

            const channel = ChannelStore?.getChannel?.(channelId);
            const guildId = channel?.guild_id ? String(channel.guild_id) : null;

            try {
                const res = await RestAPI.get({
                    url: `/channels/${channelId}/messages`,
                    query
                });

                const rawList = Array.isArray(res?.body) ? res.body : [];
                const messages = rawList
                    .map((item: any) => mapHistoryMessage(item, guildId))
                    .filter((item: BanditHistoryMessage | null): item is BanditHistoryMessage => item !== null);

                return {
                    ok: true,
                    status: typeof res?.status === "number" ? res.status : 200,
                    messages
                };
            } catch (err: any) {
                const status = typeof err?.status === "number" ? err.status : undefined;
                return {
                    ok: false,
                    messages: [],
                    status,
                    retryAfterMs: parseRetryAfterMs(err),
                    error: err?.body?.message || err?.message || String(err)
                };
            }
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
                return {
                    ok: false,
                    status,
                    retryAfterMs: parseRetryAfterMs(err),
                    error: err?.body?.message || err?.message || String(err)
                };
            }
        }
    };
}
