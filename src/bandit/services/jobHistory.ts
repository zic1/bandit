/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { DeletionJobStatus, PersistedDeletionJob } from "@bandit/services/deletionQueue";

/**
 * Job history record stored locally. Deliberately excludes raw message content.
 */
export interface CleanupJobHistoryEntry {
    id: string;
    name: string;
    mode: string;
    startedAt: number;
    completedAt: number;
    locations: string[];
    scannedCount: number;
    scheduledCount: number;
    deletedCount: number;
    alreadyGoneCount: number;
    failedCount: number;
    status: DeletionJobStatus;
    exportedFormat: string | null;
    failureSamples: Array<{
        messageId: string;
        locationLabel: string;
        error: string;
    }>;
}

const MAX_HISTORY_ENTRIES = 50;
const MAX_FAILURE_SAMPLES = 25;

/**
 * Converts a completed or cancelled deletion job into a content-free history entry.
 */
export function buildJobHistoryEntry(job: PersistedDeletionJob): CleanupJobHistoryEntry {
    return {
        id: job.id,
        name: job.name,
        mode: job.mode,
        startedAt: job.startedAt,
        completedAt: job.updatedAt,
        locations: [...job.locations],
        scannedCount: job.scannedCount,
        scheduledCount: job.totalCount,
        deletedCount: job.deletedIds.length,
        alreadyGoneCount: job.alreadyGoneIds.length,
        failedCount: job.failed.length,
        status: job.status,
        exportedFormat: job.exportedFormat ?? null,
        failureSamples: job.failed.slice(0, MAX_FAILURE_SAMPLES).map(item => ({
            messageId: item.messageId,
            locationLabel: item.locationLabel,
            error: item.error
        }))
    };
}

/**
 * Appends or updates a history entry while bounding total history size.
 */
export function upsertJobHistory(
    existing: readonly CleanupJobHistoryEntry[],
    entry: CleanupJobHistoryEntry
): CleanupJobHistoryEntry[] {
    const filtered = existing.filter(item => item.id !== entry.id);
    return [entry, ...filtered].slice(0, MAX_HISTORY_ENTRIES);
}
