/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type {
    BanditChannelInfo,
    BanditFetchHistoryResult,
    BanditHistoryMessage
} from "@bandit/api/sdk";
import { evaluateRequestRetry, sleepAbortable } from "@bandit/services/rateLimit";

export type CleanupMode =
    | "all"
    | "channel"
    | "dm"
    | "date-range"
    | "selective"
    | "recent";

export type CleanupMessageTypeFilter = "all" | "default" | "reply";

export interface CleanupFilterCriteria {
    startTimestamp?: number | null;
    endTimestamp?: number | null;
    keywords?: string[];
    onlyWithAttachments?: boolean;
    onlyWithLinks?: boolean;
    messageType?: CleanupMessageTypeFilter;
    skipPinned?: boolean;
}

export interface ScannedMessageEntry {
    id: string;
    channelId: string;
    channelName: string;
    guildId: string | null;
    guildName?: string;
    isDm: boolean;
    authorId: string;
    content: string;
    timestamp: number;
    type: number;
    pinned: boolean;
    attachments: BanditHistoryMessage["attachments"];
}

export interface InaccessibleLocation {
    channelId: string;
    channelName: string;
    guildName?: string;
    reason: string;
}

export interface UnprocessableMessageSummary {
    channelId: string;
    messageId: string;
    reason: string;
}

export interface ScanProgressUpdate {
    locationsTotal: number;
    locationsCompleted: number;
    currentLocationName: string;
    messagesScanned: number;
    matchingCount: number;
    unprocessableCount: number;
    statusMessage?: string;
}

export interface ScanResult {
    cancelled: boolean;
    scannedLocations: BanditChannelInfo[];
    inaccessibleLocations: InaccessibleLocation[];
    messagesScanned: number;
    matches: ScannedMessageEntry[];
    unprocessable: UnprocessableMessageSummary[];
    filters: CleanupFilterCriteria;
}

export interface ScanLocationsOptions {
    currentUserId: string;
    locations: BanditChannelInfo[];
    filters: CleanupFilterCriteria;
    fetchHistoryPage: (
        channelId: string,
        opts?: { before?: string; limit?: number; }
    ) => Promise<BanditFetchHistoryResult>;
    maxPagesPerChannel?: number;
    sleep?: (ms: number, signal?: AbortSignal) => Promise<boolean>;
    signal?: AbortSignal;
    onProgress?: (progress: ScanProgressUpdate) => void;
}

// Discord user accounts can delete standard messages (0) and replies (19).
// System messages (recipient add/remove, call logs, pins, boosts, etc.) are not user-deletable.
const USER_DELETABLE_MESSAGE_TYPES = new Set([0, 19]);
const LINK_REGEX = /https?:\/\/[^\s<>]+/i;

/**
 * Returns true if the Discord message type can be deleted by its ordinary user author.
 */
export function isDeletableUserMessageType(type: number): boolean {
    return USER_DELETABLE_MESSAGE_TYPES.has(type);
}

/**
 * Parses comma- or newline-separated keywords into normalized lowercase terms.
 */
export function parseKeywords(raw: string): string[] {
    if (!raw || typeof raw !== "string") return [];
    return raw
        .split(/[,\n]+/)
        .map(k => k.trim().toLowerCase())
        .filter(Boolean);
}

/**
 * Evaluates whether a message matches CleanSweep's filters.
 * Enforces authorId === currentUserId unconditionally.
 */
export function matchesCleanupFilters(
    message: BanditHistoryMessage,
    currentUserId: string,
    filters: CleanupFilterCriteria
): { matched: boolean; unprocessableReason?: string; } {
    // Hard safety rule: never match messages authored by anyone else
    if (!currentUserId || message.authorId !== currentUserId) {
        return { matched: false };
    }

    if (filters.startTimestamp != null && message.timestamp < filters.startTimestamp) {
        return { matched: false };
    }

    if (filters.endTimestamp != null && message.timestamp > filters.endTimestamp) {
        return { matched: false };
    }

    if (!isDeletableUserMessageType(message.type)) {
        return {
            matched: false,
            unprocessableReason: `System or unsupported message type (${message.type}) cannot be deleted by a user account.`
        };
    }

    if (filters.skipPinned && message.pinned) {
        return {
            matched: false,
            unprocessableReason: "Message is pinned and excluded by filter."
        };
    }

    const typeFilter = filters.messageType ?? "all";
    if (typeFilter === "default" && message.type !== 0) {
        return { matched: false };
    }
    if (typeFilter === "reply" && message.type !== 19) {
        return { matched: false };
    }

    if (filters.onlyWithAttachments && message.attachments.length === 0) {
        return { matched: false };
    }

    if (filters.onlyWithLinks && !LINK_REGEX.test(message.content)) {
        return { matched: false };
    }

    if (filters.keywords && filters.keywords.length > 0) {
        const haystack = [
            message.content,
            ...message.attachments.map(a => a.filename)
        ].join(" ").toLowerCase();

        const hasMatch = filters.keywords.some(kw => haystack.includes(kw.toLowerCase()));
        if (!hasMatch) {
            return { matched: false };
        }
    }

    return { matched: true };
}

/**
 * Scans accessible channels and DMs for messages authored by currentUserId matching filters.
 * Strictly read-only: never deletes any message.
 */
export async function scanMessageHistory(options: ScanLocationsOptions): Promise<ScanResult> {
    const {
        currentUserId,
        locations,
        filters,
        fetchHistoryPage,
        maxPagesPerChannel = 50,
        sleep = sleepAbortable,
        signal,
        onProgress
    } = options;

    const scannedLocations: BanditChannelInfo[] = [];
    const inaccessibleLocations: InaccessibleLocation[] = [];
    const matches: ScannedMessageEntry[] = [];
    const unprocessable: UnprocessableMessageSummary[] = [];
    const seenMessageIds = new Set<string>();
    let messagesScanned = 0;
    let locationsCompleted = 0;

    const emitProgress = (currentLocationName: string, statusMessage?: string) => {
        onProgress?.({
            locationsTotal: locations.length,
            locationsCompleted,
            currentLocationName,
            messagesScanned,
            matchingCount: matches.length,
            unprocessableCount: unprocessable.length,
            statusMessage
        });
    };

    for (const loc of locations) {
        if (signal?.aborted) {
            return {
                cancelled: true,
                scannedLocations,
                inaccessibleLocations,
                messagesScanned,
                matches,
                unprocessable,
                filters
            };
        }

        if (!loc.accessible) {
            inaccessibleLocations.push({
                channelId: loc.id,
                channelName: loc.name,
                guildName: loc.guildName,
                reason: loc.inaccessibleReason ?? "Channel history is inaccessible."
            });
            locationsCompleted += 1;
            emitProgress(loc.name);
            continue;
        }

        emitProgress(loc.name);
        let before: string | undefined;
        let pages = 0;
        let channelAccessible = true;

        while (pages < maxPagesPerChannel) {
            if (signal?.aborted) {
                return {
                    cancelled: true,
                    scannedLocations,
                    inaccessibleLocations,
                    messagesScanned,
                    matches,
                    unprocessable,
                    filters
                };
            }

            let pageRes: BanditFetchHistoryResult | null = null;
            let attempt = 0;

            while (true) {
                attempt += 1;
                pageRes = await fetchHistoryPage(loc.id, { before, limit: 100 });
                if (pageRes.ok) break;

                if (pageRes.status === 403 || pageRes.status === 404) {
                    inaccessibleLocations.push({
                        channelId: loc.id,
                        channelName: loc.name,
                        guildName: loc.guildName,
                        reason: pageRes.error || `HTTP ${pageRes.status}: Unable to read history.`
                    });
                    channelAccessible = false;
                    break;
                }

                const decision = evaluateRequestRetry({
                    status: pageRes.status,
                    retryAfterMs: pageRes.retryAfterMs,
                    attempt
                });

                if (!decision.shouldRetry) {
                    inaccessibleLocations.push({
                        channelId: loc.id,
                        channelName: loc.name,
                        guildName: loc.guildName,
                        reason: pageRes.error || decision.reason
                    });
                    channelAccessible = false;
                    break;
                }

                emitProgress(loc.name, decision.reason);
                const continued = await sleep(decision.delayMs, signal);
                if (!continued) {
                    return {
                        cancelled: true,
                        scannedLocations,
                        inaccessibleLocations,
                        messagesScanned,
                        matches,
                        unprocessable,
                        filters
                    };
                }
            }

            if (!channelAccessible || !pageRes?.ok) break;
            const pageMessages = pageRes.messages;
            if (pageMessages.length === 0) break;

            pages += 1;
            let reachedBeforeStart = false;

            for (const msg of pageMessages) {
                messagesScanned += 1;

                if (filters.startTimestamp != null && msg.timestamp < filters.startTimestamp) {
                    reachedBeforeStart = true;
                }

                if (seenMessageIds.has(msg.id)) continue;
                seenMessageIds.add(msg.id);

                const verdict = matchesCleanupFilters(msg, currentUserId, filters);
                if (verdict.matched) {
                    matches.push({
                        id: msg.id,
                        channelId: loc.id,
                        channelName: loc.name,
                        guildId: loc.guildId,
                        guildName: loc.guildName,
                        isDm: loc.isDm,
                        authorId: msg.authorId,
                        content: msg.content,
                        timestamp: msg.timestamp,
                        type: msg.type,
                        pinned: msg.pinned,
                        attachments: msg.attachments
                    });
                } else if (verdict.unprocessableReason) {
                    unprocessable.push({
                        channelId: loc.id,
                        messageId: msg.id,
                        reason: verdict.unprocessableReason
                    });
                }
            }

            emitProgress(loc.name);

            if (reachedBeforeStart || pageMessages.length < 100) {
                break;
            }

            const oldest = pageMessages[pageMessages.length - 1];
            if (!oldest || oldest.id === before) break;
            before = oldest.id;
        }

        if (channelAccessible) {
            scannedLocations.push(loc);
        }

        locationsCompleted += 1;
        emitProgress(loc.name);
    }

    matches.sort((a, b) => b.timestamp - a.timestamp);

    return {
        cancelled: false,
        scannedLocations,
        inaccessibleLocations,
        messagesScanned,
        matches,
        unprocessable,
        filters
    };
}
