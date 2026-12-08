/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BanditChannelInfo, BanditGuildInfo, BanditPluginContext } from "@bandit/sdk";
import {
    createDeletionQueue,
    DeletionProgressSnapshot,
    DeletionQueueItem,
    PersistedDeletionJob
} from "@bandit/services/deletionQueue";
import { buildMessageExport, MessageExportFormat } from "@bandit/services/exportService";
import {
    buildJobHistoryEntry,
    CleanupJobHistoryEntry,
    upsertJobHistory
} from "@bandit/services/jobHistory";
import {
    CleanupFilterCriteria,
    CleanupMode,
    scanMessageHistory,
    ScanProgressUpdate,
    ScanResult
} from "@bandit/services/messageScanner";

const ACTIVE_JOB_KEY = "activeJob";
const HISTORY_KEY = "history";

export interface CleanSweepScanRequest {
    mode: CleanupMode;
    jobName: string;
    locations: BanditChannelInfo[];
    filters: CleanupFilterCriteria;
    maxPagesPerChannel?: number;
}

export interface CleanSweepStateSnapshot {
    scanning: boolean;
    scanProgress: ScanProgressUpdate | null;
    scanResult: ScanResult | null;
    scanMode: CleanupMode | null;
    scanJobName: string;
    selectedMessageIds: Set<string>;
    lastExportedFormat: MessageExportFormat | null;
    deletionProgress: DeletionProgressSnapshot | null;
    history: CleanupJobHistoryEntry[];
}

export interface CleanSweepController {
    listGuilds(): BanditGuildInfo[];
    listGuildChannels(guildId: string): BanditChannelInfo[];
    listDmChannels(): BanditChannelInfo[];
    startScan(request: CleanSweepScanRequest): Promise<{ ok: boolean; error?: string; }>;
    cancelScan(): void;
    toggleMessageSelection(messageId: string): void;
    selectAllMatches(): void;
    deselectAllMatches(): void;
    exportSelected(format: MessageExportFormat): { ok: boolean; filename?: string; content?: string; mimeType?: string; error?: string; };
    startDeletion(confirmed: boolean): Promise<{ ok: boolean; error?: string; }>;
    pauseDeletion(): Promise<void>;
    resumeDeletion(): Promise<void>;
    cancelDeletion(): Promise<void>;
    retryFailed(): Promise<{ ok: boolean; error?: string; }>;
    clearHistory(): Promise<void>;
    getState(): CleanSweepStateSnapshot;
    subscribe(listener: () => void): () => void;
    dispose(): Promise<void>;
}

let activeController: CleanSweepController | null = null;
const controllerListeners = new Set<() => void>();

function notifyControllerPresence() {
    for (const listener of controllerListeners) {
        listener();
    }
}

/**
 * Returns the active CleanSweep controller when the plugin is running, or null when stopped.
 */
export function getActiveCleanSweepController(): CleanSweepController | null {
    return activeController;
}

/**
 * Registers the active CleanSweep controller instance.
 */
export function setActiveCleanSweepController(controller: CleanSweepController | null): void {
    activeController = controller;
    notifyControllerPresence();
}

/**
 * Subscribes to CleanSweep controller mount/unmount transitions.
 */
export function subscribeCleanSweepAvailability(listener: () => void): () => void {
    controllerListeners.add(listener);
    return () => controllerListeners.delete(listener);
}

/**
 * Creates CleanSweep's runtime controller wired to a BanditPluginContext.
 */
export async function createCleanSweepController(
    ctx: BanditPluginContext,
    overrides?: {
        sleep?: (ms: number, signal?: AbortSignal) => Promise<boolean>;
        postSuccessDelayMs?: number;
    }
): Promise<CleanSweepController> {
    let scanning = false;
    let scanAbort: AbortController | null = null;
    let scanProgress: ScanProgressUpdate | null = null;
    let scanResult: ScanResult | null = null;
    let scanMode: CleanupMode | null = null;
    let scanJobName = "";
    let selectedMessageIds = new Set<string>();
    let lastExportedFormat: MessageExportFormat | null = null;
    let history: CleanupJobHistoryEntry[] = [];

    const listeners = new Set<() => void>();
    const emit = () => {
        for (const listener of listeners) {
            listener();
        }
    };

    await ctx.storage.migrate(1, async (_from, storage) => {
        const existingHistory = await storage.get<CleanupJobHistoryEntry[]>(HISTORY_KEY);
        if (!Array.isArray(existingHistory)) {
            await storage.set(HISTORY_KEY, []);
        }
    });

    const loadedHistory = await ctx.storage.get<CleanupJobHistoryEntry[]>(HISTORY_KEY);
    if (Array.isArray(loadedHistory)) {
        history = loadedHistory;
    }

    const queue = createDeletionQueue({
        getCurrentUserId: () => ctx.messages.getCurrentUserId(),
        deleteOwnMessage: (channelId, messageId, authorId) =>
            ctx.messages.deleteOwn(channelId, messageId, authorId),
        persistJob: async job => {
            if (job) {
                await ctx.storage.set(ACTIVE_JOB_KEY, job);
            } else {
                await ctx.storage.remove(ACTIVE_JOB_KEY);
            }
        },
        onComplete: async completedJob => {
            const entry = buildJobHistoryEntry(completedJob);
            history = upsertJobHistory(history, entry);
            await ctx.storage.set(HISTORY_KEY, history);
            emit();

            if (ctx.settings.get<boolean>("notifyOnComplete") && ctx.hasPermission("notifications.create")) {
                const statusText = completedJob.status === "cancelled"
                    ? "cancelled"
                    : completedJob.failed.length > 0
                        ? `finished with ${completedJob.failed.length} failure(s)`
                        : "completed";
                ctx.notifications.show({
                    title: `CleanSweep ${statusText}`,
                    body: `Deleted ${completedJob.deletedIds.length} message(s) from ${completedJob.locations.length} location(s).`
                });
            }
        },
        sleep: overrides?.sleep,
        postSuccessDelayMs: overrides?.postSuccessDelayMs
    });

    const unsubQueue = queue.subscribe(() => emit());

    const persistedJob = await ctx.storage.get<PersistedDeletionJob>(ACTIVE_JOB_KEY);
    if (persistedJob && Array.isArray(persistedJob.pending) && persistedJob.pending.length > 0) {
        queue.restoreJob(persistedJob);
    }

    const getSelectedEntries = () => {
        if (!scanResult) return [];
        return scanResult.matches.filter(m => selectedMessageIds.has(m.id));
    };

    const startScan = async (request: CleanSweepScanRequest): Promise<{ ok: boolean; error?: string; }> => {
        if (scanning) {
            return { ok: false, error: "A scan is already in progress." };
        }

        const activeDeletion = queue.getSnapshot();
        if (activeDeletion && (activeDeletion.status === "running" || activeDeletion.status === "paused")) {
            return { ok: false, error: "Finish or cancel the active deletion job before starting a new scan." };
        }

        const currentUserId = ctx.messages.getCurrentUserId();
        if (!currentUserId) {
            return { ok: false, error: "Unable to determine the currently authenticated Discord user." };
        }

        if (request.locations.length === 0) {
            return { ok: false, error: "Select at least one server, channel, or DM to scan." };
        }

        scanning = true;
        scanAbort = new AbortController();
        scanProgress = {
            locationsTotal: request.locations.length,
            locationsCompleted: 0,
            currentLocationName: request.locations[0].name,
            messagesScanned: 0,
            matchingCount: 0,
            unprocessableCount: 0
        };
        scanResult = null;
        scanMode = request.mode;
        scanJobName = request.jobName.trim() || `CleanSweep (${request.mode})`;
        selectedMessageIds = new Set();
        lastExportedFormat = null;
        emit();

        try {
            const maxPages = request.maxPagesPerChannel ??
                Number(ctx.settings.get<number>("maxPagesPerChannel") ?? 25);

            const result = await scanMessageHistory({
                currentUserId,
                locations: request.locations,
                filters: request.filters,
                fetchHistoryPage: (channelId, opts) => ctx.messages.fetchHistoryPage(channelId, opts),
                maxPagesPerChannel: maxPages,
                sleep: overrides?.sleep,
                signal: scanAbort.signal,
                onProgress: progress => {
                    scanProgress = progress;
                    emit();
                }
            });

            scanResult = result;
            selectedMessageIds = new Set(result.matches.map(m => m.id));
            return { ok: true };
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            ctx.logger.error("Scan failed", err);
            return { ok: false, error: message };
        } finally {
            scanning = false;
            scanAbort = null;
            emit();
        }
    };

    const cancelScan = () => {
        scanAbort?.abort();
    };

    const toggleMessageSelection = (messageId: string) => {
        const next = new Set(selectedMessageIds);
        if (next.has(messageId)) {
            next.delete(messageId);
        } else {
            next.add(messageId);
        }
        selectedMessageIds = next;
        emit();
    };

    const selectAllMatches = () => {
        if (!scanResult) return;
        selectedMessageIds = new Set(scanResult.matches.map(m => m.id));
        emit();
    };

    const deselectAllMatches = () => {
        selectedMessageIds = new Set();
        emit();
    };

    const exportSelected = (format: MessageExportFormat) => {
        const selected = getSelectedEntries();
        if (selected.length === 0) {
            return { ok: false, error: "Select at least one message to export." };
        }

        const built = buildMessageExport(selected, format);
        lastExportedFormat = format;
        emit();
        return {
            ok: true,
            filename: built.filename,
            content: built.content,
            mimeType: built.mimeType
        };
    };

    const startDeletion = async (confirmed: boolean): Promise<{ ok: boolean; error?: string; }> => {
        if (!confirmed) {
            return { ok: false, error: "Explicit confirmation is required before deleting messages." };
        }

        if (scanning) {
            return { ok: false, error: "Wait for the current scan to finish before starting deletion." };
        }

        const selected = getSelectedEntries();
        if (!scanResult || selected.length === 0) {
            return { ok: false, error: "There are no selected messages to delete." };
        }

        const locationNames = Array.from(new Set(
            selected.map(m => m.isDm ? m.channelName : `${m.guildName ?? "Server"} / ${m.channelName}`)
        ));

        const items: DeletionQueueItem[] = selected.map(m => ({
            messageId: m.id,
            channelId: m.channelId,
            authorId: m.authorId,
            locationLabel: m.isDm ? m.channelName : `${m.guildName ?? "Server"} / ${m.channelName}`
        }));

        const jobId = `cs-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const res = await queue.startJob({
            id: jobId,
            name: scanJobName || "CleanSweep Cleanup",
            mode: scanMode ?? "selective",
            locations: locationNames,
            scannedCount: scanResult.messagesScanned,
            items,
            exportedFormat: lastExportedFormat
        });

        emit();
        return res;
    };

    const clearHistory = async () => {
        history = [];
        await ctx.storage.set(HISTORY_KEY, []);
        emit();
    };

    const dispose = async () => {
        scanAbort?.abort();
        await queue.pause();
        unsubQueue();
        listeners.clear();
    };

    return {
        listGuilds: () => ctx.channels.listGuilds(),
        listGuildChannels: guildId => ctx.channels.listGuildChannels(guildId),
        listDmChannels: () => ctx.channels.listDmChannels(),
        startScan,
        cancelScan,
        toggleMessageSelection,
        selectAllMatches,
        deselectAllMatches,
        exportSelected,
        startDeletion,
        pauseDeletion: () => queue.pause(),
        resumeDeletion: () => queue.resume(),
        cancelDeletion: () => queue.cancel(),
        retryFailed: () => queue.retryFailed(),
        clearHistory,
        getState: () => ({
            scanning,
            scanProgress,
            scanResult,
            scanMode,
            scanJobName,
            selectedMessageIds: new Set(selectedMessageIds),
            lastExportedFormat,
            deletionProgress: queue.getSnapshot(),
            history: [...history]
        }),
        subscribe: listener => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        dispose
    };
}
