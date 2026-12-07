/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BanditDeleteMessageResult, BanditMessageCreateEvent } from "@bandit/sdk";

export type AutoDeleteExpirationUnit = "minutes" | "hours" | "days";

export interface AutoDeleteConfig {
    paused: boolean;
    expirationUnit: AutoDeleteExpirationUnit;
    expirationValue: number;
    minDeleteDelayMs: number;
    enableInDms: boolean;
    allowedGuildIds: string;
    excludedGuildIds: string;
    allowedChannelIds: string;
    excludedChannelIds: string;
    skipPinned: boolean;
    skipAttachments: boolean;
}

export interface AutoDeleteQueuedItem {
    messageId: string;
    channelId: string;
    guildId: string | null;
    authorId: string;
    deleteAt: number;
    attempts: number;
}

export interface AutoDeleteStatus {
    queuedCount: number;
    deletedCount: number;
    failedCount: number;
    paused: boolean;
    nextDeleteAt: number | null;
    rateLimitedUntil: number | null;
    lastError: string | null;
}

const UNIT_TO_MS: Record<AutoDeleteExpirationUnit, number> = {
    minutes: 60_000,
    hours: 3_600_000,
    days: 86_400_000
};

/**
 * Parses a comma, space, or newline separated list of Discord snowflake IDs.
 */
export function parseSnowflakeList(raw: string): Set<string> {
    if (!raw || typeof raw !== "string") return new Set();
    return new Set(
        raw
            .split(/[\s,]+/)
            .map(part => part.trim())
            .filter(part => /^\d{15,22}$/.test(part))
    );
}

/**
 * Computes expiration duration in milliseconds from unit and value.
 */
export function computeExpirationMs(unit: AutoDeleteExpirationUnit, value: number): number {
    const safeValue = Math.max(1, Number.isFinite(value) ? value : 1);
    return safeValue * (UNIT_TO_MS[unit] ?? UNIT_TO_MS.hours);
}

/**
 * Determines whether a newly created message is eligible for automatic deletion.
 */
export function shouldAutoDeleteMessage(
    message: BanditMessageCreateEvent,
    currentUserId: string | null,
    config: AutoDeleteConfig,
    isDmChannel: boolean
): boolean {
    if (!currentUserId || message.authorId !== currentUserId) return false;
    if (config.skipPinned && message.pinned) return false;
    if (config.skipAttachments && message.hasAttachments) return false;

    const excludedChannels = parseSnowflakeList(config.excludedChannelIds);
    if (excludedChannels.has(message.channelId)) return false;

    const allowedChannels = parseSnowflakeList(config.allowedChannelIds);
    if (allowedChannels.size > 0 && !allowedChannels.has(message.channelId)) {
        return false;
    }

    if (isDmChannel || !message.guildId) {
        return config.enableInDms || allowedChannels.has(message.channelId);
    }

    const excludedGuilds = parseSnowflakeList(config.excludedGuildIds);
    if (excludedGuilds.has(message.guildId)) return false;

    const allowedGuilds = parseSnowflakeList(config.allowedGuildIds);
    if (allowedGuilds.size > 0 && !allowedGuilds.has(message.guildId)) {
        return false;
    }

    return true;
}

export interface AutoDeleteSchedulerDeps {
    now?: () => number;
    getConfig: () => AutoDeleteConfig;
    deleteMessage: (channelId: string, messageId: string, authorId: string) => Promise<BanditDeleteMessageResult>;
    saveQueue: (items: AutoDeleteQueuedItem[]) => Promise<void>;
    onLog?: (level: "info" | "warn" | "error", message: string) => void;
}

const MAX_ATTEMPTS = 3;

/**
 * Creates a rate-limit-aware message deletion queue scheduler for AutoDelete.
 */
export function createAutoDeleteScheduler(deps: AutoDeleteSchedulerDeps) {
    const now = deps.now ?? (() => Date.now());
    let queue: AutoDeleteQueuedItem[] = [];
    let timer: ReturnType<typeof setTimeout> | null = null;
    let running = false;
    let processing = false;
    let deletedCount = 0;
    let failedCount = 0;
    let rateLimitedUntil: number | null = null;
    let lastError: string | null = null;

    const clearTimer = () => {
        if (timer !== null) {
            clearTimeout(timer);
            timer = null;
        }
    };

    const scheduleNext = () => {
        clearTimer();
        if (!running || processing) return;

        const config = deps.getConfig();
        if (config.paused || queue.length === 0) return;

        const nextItem = queue[0];
        const earliest = Math.max(nextItem.deleteAt, rateLimitedUntil ?? 0);
        const delay = Math.max(0, earliest - now());

        timer = setTimeout(() => {
            timer = null;
            void processDue();
        }, delay);
    };

    const persist = async () => {
        try {
            await deps.saveQueue(queue);
        } catch (err) {
            deps.onLog?.("error", `Failed to persist AutoDelete queue: ${String(err)}`);
        }
    };

    const enqueue = async (item: Omit<AutoDeleteQueuedItem, "attempts">): Promise<void> => {
        if (queue.some(q => q.messageId === item.messageId)) return;
        queue.push({ ...item, attempts: 0 });
        queue.sort((a, b) => a.deleteAt - b.deleteAt);
        await persist();
        scheduleNext();
    };

    const removeByMessageId = async (messageId: string): Promise<void> => {
        const before = queue.length;
        queue = queue.filter(item => item.messageId !== messageId);
        if (queue.length !== before) {
            await persist();
            scheduleNext();
        }
    };

    const processDue = async (): Promise<void> => {
        if (!running || processing) return;
        const config = deps.getConfig();
        if (config.paused || queue.length === 0) return;

        const currentTime = now();
        if (rateLimitedUntil && currentTime < rateLimitedUntil) {
            scheduleNext();
            return;
        }

        const item = queue[0];
        if (!item || item.deleteAt > currentTime) {
            scheduleNext();
            return;
        }

        processing = true;
        try {
            const result = await deps.deleteMessage(item.channelId, item.messageId, item.authorId);

            if (result.ok || result.status === 404) {
                queue.shift();
                if (result.ok) deletedCount += 1;
                lastError = null;
                rateLimitedUntil = now() + Math.max(500, config.minDeleteDelayMs);
            } else if (result.status === 429) {
                const backoff = Math.max(result.retryAfterMs ?? 5_000, config.minDeleteDelayMs);
                rateLimitedUntil = now() + backoff;
                lastError = `Rate limited by Discord; backing off ${Math.ceil(backoff / 1000)}s.`;
                deps.onLog?.("warn", lastError);
            } else if (result.status === 403) {
                queue.shift();
                failedCount += 1;
                lastError = result.error ?? "Permission denied when deleting message.";
                deps.onLog?.("warn", lastError);
            } else {
                item.attempts += 1;
                lastError = result.error ?? "Failed to delete message.";
                if (item.attempts >= MAX_ATTEMPTS) {
                    queue.shift();
                    failedCount += 1;
                    deps.onLog?.("error", `Dropped message ${item.messageId} after ${MAX_ATTEMPTS} failed attempts: ${lastError}`);
                } else {
                    const retryDelay = Math.max(5_000 * item.attempts, config.minDeleteDelayMs);
                    item.deleteAt = now() + retryDelay;
                    queue.sort((a, b) => a.deleteAt - b.deleteAt);
                }
            }

            await persist();
        } finally {
            processing = false;
            scheduleNext();
        }
    };

    const loadQueue = (items: AutoDeleteQueuedItem[]) => {
        queue = items
            .filter(item => item && typeof item.messageId === "string" && typeof item.channelId === "string")
            .sort((a, b) => a.deleteAt - b.deleteAt);
    };

    const clearQueue = async () => {
        queue = [];
        lastError = null;
        await persist();
        clearTimer();
    };

    const start = () => {
        running = true;
        scheduleNext();
    };

    const stop = () => {
        running = false;
        clearTimer();
    };

    const refreshSchedule = () => {
        scheduleNext();
    };

    const getStatus = (): AutoDeleteStatus => ({
        queuedCount: queue.length,
        deletedCount,
        failedCount,
        paused: deps.getConfig().paused,
        nextDeleteAt: queue[0]?.deleteAt ?? null,
        rateLimitedUntil,
        lastError
    });

    return {
        loadQueue,
        enqueue,
        removeByMessageId,
        processDue,
        clearQueue,
        start,
        stop,
        refreshSchedule,
        getStatus
    };
}

export type AutoDeleteSchedulerInstance = ReturnType<typeof createAutoDeleteScheduler>;
