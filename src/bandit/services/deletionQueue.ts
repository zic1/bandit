/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BanditDeleteMessageResult } from "@bandit/api/sdk";
import { evaluateRequestRetry, sleepAbortable } from "@bandit/services/rateLimit";

export type DeletionJobStatus =
    | "idle"
    | "running"
    | "paused"
    | "completed"
    | "completed_with_errors"
    | "cancelled";

export interface DeletionQueueItem {
    messageId: string;
    channelId: string;
    authorId: string;
    locationLabel: string;
}

export interface FailedDeletionItem extends DeletionQueueItem {
    status?: number;
    error: string;
    attempts: number;
}

/**
 * Recoverable job state persisted locally without storing raw message content.
 */
export interface PersistedDeletionJob {
    id: string;
    name: string;
    mode: string;
    startedAt: number;
    updatedAt: number;
    locations: string[];
    scannedCount: number;
    totalCount: number;
    pending: DeletionQueueItem[];
    deletedIds: string[];
    alreadyGoneIds: string[];
    failed: FailedDeletionItem[];
    status: DeletionJobStatus;
    exportedFormat?: string | null;
}

export interface DeletionProgressSnapshot {
    jobId: string;
    jobName: string;
    status: DeletionJobStatus;
    totalCount: number;
    pendingCount: number;
    deletedCount: number;
    alreadyGoneCount: number;
    failedCount: number;
    failedItems: FailedDeletionItem[];
    statusNote: string | null;
}

export interface CreateDeletionQueueOptions {
    getCurrentUserId: () => string | null;
    deleteOwnMessage: (channelId: string, messageId: string, authorId: string) => Promise<BanditDeleteMessageResult>;
    persistJob?: (job: PersistedDeletionJob | null) => Promise<void>;
    onComplete?: (job: PersistedDeletionJob) => Promise<void> | void;
    sleep?: (ms: number, signal?: AbortSignal) => Promise<boolean>;
    /** Minimum spacing in ms after a successful deletion to avoid triggering unnecessary 429s */
    postSuccessDelayMs?: number;
}

/**
 * Creates a sequential, rate-limit-aware, recoverable own-message deletion queue.
 */
export function createDeletionQueue(options: CreateDeletionQueueOptions) {
    const {
        getCurrentUserId,
        deleteOwnMessage,
        persistJob,
        onComplete,
        sleep = sleepAbortable,
        postSuccessDelayMs = 350
    } = options;

    let activeJob: PersistedDeletionJob | null = null;
    let statusNote: string | null = null;
    let abortController: AbortController | null = null;
    let runLoopPromise: Promise<void> | null = null;
    const subscribers = new Set<(snapshot: DeletionProgressSnapshot | null) => void>();

    const getSnapshot = (): DeletionProgressSnapshot | null => {
        if (!activeJob) return null;
        return {
            jobId: activeJob.id,
            jobName: activeJob.name,
            status: activeJob.status,
            totalCount: activeJob.totalCount,
            pendingCount: activeJob.pending.length,
            deletedCount: activeJob.deletedIds.length,
            alreadyGoneCount: activeJob.alreadyGoneIds.length,
            failedCount: activeJob.failed.length,
            failedItems: [...activeJob.failed],
            statusNote
        };
    };

    const emit = () => {
        const snap = getSnapshot();
        for (const listener of subscribers) {
            listener(snap);
        }
    };

    const saveState = async () => {
        if (!persistJob) return;
        if (
            !activeJob ||
            activeJob.status === "completed" ||
            activeJob.status === "completed_with_errors" ||
            activeJob.status === "cancelled"
        ) {
            await persistJob(null);
            return;
        }
        await persistJob(structuredClone(activeJob));
    };

    const processLoop = async () => {
        if (!activeJob) return;
        abortController = new AbortController();
        const { signal } = abortController;
        const processedSet = new Set<string>([
            ...activeJob.deletedIds,
            ...activeJob.alreadyGoneIds
        ]);

        while (activeJob && activeJob.status === "running" && activeJob.pending.length > 0) {
            if (signal.aborted) break;

            const item = activeJob.pending[0];
            if (processedSet.has(item.messageId)) {
                activeJob.pending.shift();
                continue;
            }

            const currentUserId = getCurrentUserId();
            if (!currentUserId || item.authorId !== currentUserId) {
                activeJob.pending.shift();
                activeJob.failed.push({
                    ...item,
                    status: 403,
                    error: "Skipped: message is not authored by the currently authenticated user.",
                    attempts: 1
                });
                activeJob.updatedAt = Date.now();
                await saveState();
                emit();
                continue;
            }

            let attempt = 0;
            let resolved = false;

            while (!resolved && activeJob.status === "running" && !signal.aborted) {
                attempt += 1;
                const res = await deleteOwnMessage(item.channelId, item.messageId, item.authorId);

                if (res.ok) {
                    activeJob.pending.shift();
                    activeJob.deletedIds.push(item.messageId);
                    processedSet.add(item.messageId);
                    statusNote = null;
                    resolved = true;

                    activeJob.updatedAt = Date.now();
                    await saveState();
                    emit();

                    if (activeJob.pending.length > 0 && postSuccessDelayMs > 0) {
                        await sleep(postSuccessDelayMs, signal);
                    }
                    break;
                }

                if (res.status === 404) {
                    activeJob.pending.shift();
                    activeJob.alreadyGoneIds.push(item.messageId);
                    processedSet.add(item.messageId);
                    statusNote = null;
                    resolved = true;

                    activeJob.updatedAt = Date.now();
                    await saveState();
                    emit();
                    break;
                }

                const decision = evaluateRequestRetry({
                    status: res.status,
                    retryAfterMs: res.retryAfterMs,
                    attempt
                });

                if (decision.shouldRetry) {
                    statusNote = decision.reason;
                    emit();
                    const continued = await sleep(decision.delayMs, signal);
                    if (!continued) break;
                    continue;
                }

                activeJob.pending.shift();
                activeJob.failed.push({
                    ...item,
                    status: res.status,
                    error: res.error || decision.reason,
                    attempts: attempt
                });
                statusNote = null;
                resolved = true;

                activeJob.updatedAt = Date.now();
                await saveState();
                emit();
            }
        }

        if (activeJob && activeJob.status === "running" && activeJob.pending.length === 0) {
            activeJob.status = activeJob.failed.length > 0 ? "completed_with_errors" : "completed";
            activeJob.updatedAt = Date.now();
            statusNote = null;
            await saveState();
            await onComplete?.(structuredClone(activeJob));
            emit();
        }
    };

    const startJob = async (params: {
        id: string;
        name: string;
        mode: string;
        locations: string[];
        scannedCount: number;
        items: DeletionQueueItem[];
        exportedFormat?: string | null;
    }): Promise<{ ok: boolean; error?: string; }> => {
        if (activeJob && (activeJob.status === "running" || activeJob.status === "paused")) {
            return {
                ok: false,
                error: "Another cleanup job is already in progress. Pause, complete, or cancel it first."
            };
        }

        // Deduplicate message IDs before queueing
        const uniqueItems: DeletionQueueItem[] = [];
        const seen = new Set<string>();
        for (const item of params.items) {
            if (seen.has(item.messageId)) continue;
            seen.add(item.messageId);
            uniqueItems.push(item);
        }

        const now = Date.now();
        activeJob = {
            id: params.id,
            name: params.name,
            mode: params.mode,
            startedAt: now,
            updatedAt: now,
            locations: [...params.locations],
            scannedCount: params.scannedCount,
            totalCount: uniqueItems.length,
            pending: uniqueItems,
            deletedIds: [],
            alreadyGoneIds: [],
            failed: [],
            status: uniqueItems.length === 0 ? "completed" : "running",
            exportedFormat: params.exportedFormat ?? null
        };
        statusNote = null;

        await saveState();
        emit();

        if (activeJob.status === "completed") {
            await onComplete?.(structuredClone(activeJob));
            return { ok: true };
        }

        runLoopPromise = processLoop();
        return { ok: true };
    };

    const restoreJob = (persisted: PersistedDeletionJob): void => {
        if (activeJob && (activeJob.status === "running" || activeJob.status === "paused")) return;
        activeJob = {
            ...structuredClone(persisted),
            // Restored jobs always start paused so the user explicitly chooses to resume after restart
            status: persisted.pending.length > 0 ? "paused" : "completed"
        };
        statusNote = activeJob.status === "paused"
            ? "Recovered unfinished job from previous session. Click Resume to continue."
            : null;
        emit();
    };

    const pause = async (): Promise<void> => {
        if (!activeJob || activeJob.status !== "running") return;
        activeJob.status = "paused";
        activeJob.updatedAt = Date.now();
        statusNote = "Paused by user.";
        abortController?.abort();
        await runLoopPromise;
        await saveState();
        emit();
    };

    const resume = async (): Promise<void> => {
        if (!activeJob || activeJob.status !== "paused") return;
        if (activeJob.pending.length === 0) {
            activeJob.status = activeJob.failed.length > 0 ? "completed_with_errors" : "completed";
            await saveState();
            emit();
            return;
        }
        activeJob.status = "running";
        activeJob.updatedAt = Date.now();
        statusNote = null;
        await saveState();
        emit();
        runLoopPromise = processLoop();
    };

    const cancel = async (): Promise<void> => {
        if (!activeJob) return;
        if (activeJob.status === "running" || activeJob.status === "paused") {
            activeJob.status = "cancelled";
            activeJob.updatedAt = Date.now();
            statusNote = "Cancelled by user.";
            abortController?.abort();
            await runLoopPromise;
            await saveState();
            await onComplete?.(structuredClone(activeJob));
            emit();
        }
    };

    const retryFailed = async (): Promise<{ ok: boolean; error?: string; }> => {
        if (!activeJob) {
            return { ok: false, error: "No cleanup job is loaded." };
        }
        if (activeJob.status === "running") {
            return { ok: false, error: "Wait until the active run finishes or pauses before retrying failed items." };
        }
        if (activeJob.failed.length === 0) {
            return { ok: false, error: "There are no failed items to retry." };
        }

        const retryItems: DeletionQueueItem[] = activeJob.failed.map(item => ({
            messageId: item.messageId,
            channelId: item.channelId,
            authorId: item.authorId,
            locationLabel: item.locationLabel
        }));

        activeJob.failed = [];
        activeJob.pending = [...activeJob.pending, ...retryItems];
        activeJob.status = "running";
        activeJob.updatedAt = Date.now();
        statusNote = `Retrying ${retryItems.length} failed item(s)...`;
        await saveState();
        emit();
        runLoopPromise = processLoop();
        return { ok: true };
    };

    const waitUntilIdle = async (): Promise<void> => {
        if (runLoopPromise) {
            await runLoopPromise;
        }
    };

    const subscribe = (listener: (snapshot: DeletionProgressSnapshot | null) => void): (() => void) => {
        subscribers.add(listener);
        return () => subscribers.delete(listener);
    };

    return {
        startJob,
        restoreJob,
        pause,
        resume,
        cancel,
        retryFailed,
        waitUntilIdle,
        getSnapshot,
        getActiveJob: () => activeJob ? structuredClone(activeJob) : null,
        subscribe
    };
}

export type DeletionQueueInstance = ReturnType<typeof createDeletionQueue>;
