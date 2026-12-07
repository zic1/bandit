/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import {
    AutoDeleteConfig,
    AutoDeleteExpirationUnit,
    AutoDeleteQueuedItem,
    AutoDeleteSchedulerInstance,
    computeExpirationMs,
    createAutoDeleteScheduler,
    shouldAutoDeleteMessage
} from "@bandit/plugins/autoDelete/scheduler";
import { BanditPluginContext, defineBanditPlugin } from "@bandit/sdk";

const QUEUE_STORAGE_KEY = "queue";

let activeScheduler: AutoDeleteSchedulerInstance | null = null;

function readConfig(ctx: BanditPluginContext): AutoDeleteConfig {
    return {
        paused: Boolean(ctx.settings.get<boolean>("paused")),
        expirationUnit: (ctx.settings.get<AutoDeleteExpirationUnit>("expirationUnit") ?? "hours"),
        expirationValue: Number(ctx.settings.get<number>("expirationValue") ?? 24),
        minDeleteDelayMs: Number(ctx.settings.get<number>("minDeleteDelayMs") ?? 2000),
        enableInDms: Boolean(ctx.settings.get<boolean>("enableInDms")),
        allowedGuildIds: String(ctx.settings.get<string>("allowedGuildIds") ?? ""),
        excludedGuildIds: String(ctx.settings.get<string>("excludedGuildIds") ?? ""),
        allowedChannelIds: String(ctx.settings.get<string>("allowedChannelIds") ?? ""),
        excludedChannelIds: String(ctx.settings.get<string>("excludedChannelIds") ?? ""),
        skipPinned: Boolean(ctx.settings.get<boolean>("skipPinned")),
        skipAttachments: Boolean(ctx.settings.get<boolean>("skipAttachments"))
    };
}

export default defineBanditPlugin({
    id: "bandit.autodelete",
    name: "AutoDelete",
    description: "Automatically schedule deletion of your own newly sent messages after a configurable expiration period while respecting Discord API rate limits.",
    version: "0.1.0",
    author: "Bandit Team",
    repository: "https://github.com/zic1/bandit",
    minBanditVersion: "0.2.0-alpha.1",
    category: "privacy",
    tags: ["privacy", "messages", "first-party"],

    permissions: [
        {
            permission: "messages.read",
            reason: "Observe your own newly sent messages so they can be added to the local expiration queue."
        },
        {
            permission: "messages.delete.own",
            reason: "Delete your own expired messages through Discord's message deletion endpoint."
        },
        {
            permission: "channels.read",
            reason: "Determine whether a message belongs to a DM, allowed server, or excluded channel."
        },
        {
            permission: "storage.local",
            reason: "Persist the pending deletion queue locally across client restarts."
        },
        {
            permission: "settings.read",
            reason: "Read your expiration periods, scope filters, exclusion rules, and pause state."
        },
        {
            permission: "notifications.create",
            reason: "Report queue status when requested from settings."
        }
    ],

    settings: {
        honestyNotice: {
            type: "info",
            group: "Important Limitations",
            tone: "warning",
            label: "What Message Deletion Can & Cannot Do",
            description: "AutoDelete requests deletion of your own messages from Discord's servers. It cannot remove screenshots, OS notifications, bot logs, external archives, or copies already seen by other users. Disabling AutoDelete stops future deletions and does not restore already deleted messages."
        },
        paused: {
            type: "boolean",
            group: "Schedule",
            label: "Pause AutoDelete",
            description: "Temporarily pause scheduled deletions while keeping your pending queue intact.",
            default: false
        },
        expirationUnit: {
            type: "select",
            group: "Schedule",
            label: "Expiration Unit",
            description: "Time unit applied to the expiration period below.",
            default: "hours",
            options: [
                { label: "Minutes", value: "minutes" },
                { label: "Hours", value: "hours" },
                { label: "Days", value: "days" }
            ]
        },
        expirationValue: {
            type: "slider",
            group: "Schedule",
            label: "Expiration Period",
            description: "How long after sending before your message is scheduled for deletion.",
            min: 1,
            max: 72,
            step: 1,
            default: 24
        },
        minDeleteDelayMs: {
            type: "slider",
            group: "Schedule",
            label: "Minimum Spacing Between Deletions",
            description: "Minimum delay between consecutive deletion requests to stay well within Discord rate limits.",
            min: 1000,
            max: 10_000,
            step: 500,
            default: 2000,
            unit: "ms"
        },
        enableInDms: {
            type: "boolean",
            group: "Scope Rules",
            label: "Enable in Direct Messages",
            description: "Automatically schedule deletion of your own messages sent in DMs and group DMs.",
            default: false
        },
        allowedGuildIds: {
            type: "string",
            group: "Scope Rules",
            label: "Allowed Server IDs (optional)",
            description: "Comma-separated server IDs. Leave blank to allow all servers not listed under Excluded Server IDs.",
            placeholder: "e.g. 123456789012345678",
            default: ""
        },
        excludedGuildIds: {
            type: "string",
            group: "Scope Rules",
            label: "Excluded Server IDs",
            description: "Comma-separated server IDs where AutoDelete will never schedule deletions.",
            placeholder: "e.g. 123456789012345678",
            default: ""
        },
        allowedChannelIds: {
            type: "string",
            group: "Scope Rules",
            label: "Allowed Channel IDs (optional)",
            description: "Comma-separated channel IDs. When set, only messages in these channels are queued.",
            placeholder: "e.g. 123456789012345678",
            default: ""
        },
        excludedChannelIds: {
            type: "string",
            group: "Scope Rules",
            label: "Excluded Channel IDs",
            description: "Comma-separated channel IDs always excluded from AutoDelete.",
            placeholder: "e.g. 123456789012345678",
            default: ""
        },
        skipPinned: {
            type: "boolean",
            group: "Exclusion Rules",
            label: "Skip Pinned Messages",
            description: "Do not queue messages that are already marked as pinned.",
            default: true
        },
        skipAttachments: {
            type: "boolean",
            group: "Exclusion Rules",
            label: "Skip Messages with Attachments",
            description: "Preserve messages containing uploaded images or files.",
            default: false
        },
        viewStatus: {
            type: "button",
            group: "Status & Queue",
            label: "Deletion Queue Status",
            description: "Inspect queued, deleted, and failed counts for the current session.",
            buttonLabel: "Show Status",
            variant: "secondary",
            onClick(rawContext) {
                const ctx = rawContext as BanditPluginContext;
                if (!activeScheduler) {
                    ctx.notifications.show({
                        title: "AutoDelete",
                        body: "AutoDelete is currently stopped."
                    });
                    return;
                }

                const status = activeScheduler.getStatus();
                const stateLabel = status.paused ? "Paused" : "Active";
                ctx.notifications.show({
                    title: `AutoDelete (${stateLabel})`,
                    body: `Queued: ${status.queuedCount} · Deleted: ${status.deletedCount} · Failed: ${status.failedCount}${status.lastError ? ` · ${status.lastError}` : ""}`
                });
            }
        },
        clearPendingQueue: {
            type: "button",
            group: "Status & Queue",
            label: "Clear Pending Queue",
            description: "Cancels all pending scheduled deletions stored locally.",
            buttonLabel: "Clear Pending Queue",
            variant: "danger",
            async onClick(rawContext) {
                const ctx = rawContext as BanditPluginContext;
                if (activeScheduler) {
                    await activeScheduler.clearQueue();
                } else {
                    await ctx.storage.remove(QUEUE_STORAGE_KEY);
                }
                ctx.notifications.show({
                    title: "AutoDelete",
                    body: "Cleared all pending scheduled deletions."
                });
            }
        }
    },

    async start(ctx) {
        await ctx.storage.migrate(1, async (_from, storage) => {
            const existing = await storage.get<AutoDeleteQueuedItem[]>(QUEUE_STORAGE_KEY);
            if (!Array.isArray(existing)) {
                await storage.set(QUEUE_STORAGE_KEY, []);
            }
        });

        const scheduler = createAutoDeleteScheduler({
            getConfig: () => readConfig(ctx),
            deleteMessage: (channelId, messageId, authorId) =>
                ctx.messages.deleteOwn(channelId, messageId, authorId),
            saveQueue: items => ctx.storage.set(QUEUE_STORAGE_KEY, items),
            onLog: (level, message) => ctx.logger[level](message)
        });

        const savedQueue = (await ctx.storage.get<AutoDeleteQueuedItem[]>(QUEUE_STORAGE_KEY)) ?? [];
        scheduler.loadQueue(savedQueue);
        scheduler.start();
        activeScheduler = scheduler;

        ctx.events.subscribe("message:create", message => {
            const config = readConfig(ctx);
            const currentUserId = ctx.messages.getCurrentUserId();
            const channel = ctx.channels.get(message.channelId);
            const isDm = channel ? channel.isDm : !message.guildId;

            if (!shouldAutoDeleteMessage(message, currentUserId, config, isDm)) {
                return;
            }

            const ttlMs = computeExpirationMs(config.expirationUnit, config.expirationValue);
            void scheduler.enqueue({
                messageId: message.id,
                channelId: message.channelId,
                guildId: message.guildId,
                authorId: message.authorId,
                deleteAt: message.timestamp + ttlMs
            });
        });

        ctx.events.subscribe("message:delete", deleted => {
            void scheduler.removeByMessageId(deleted.id);
        });

        ctx.settings.onChange(() => {
            scheduler.refreshSchedule();
        });

        ctx.onCleanup(() => {
            scheduler.stop();
            if (activeScheduler === scheduler) {
                activeScheduler = null;
            }
        });

        ctx.logger.info(`Started with ${savedQueue.length} queued message(s).`);
    },

    stop(ctx) {
        ctx.logger.info("Stopped.");
    }
});
