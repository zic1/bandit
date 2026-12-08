/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    BanditChannelInfo,
    BanditDeleteMessageResult,
    BanditHistoryMessage,
    BanditPluginRuntimeAdapter,
    createBanditPluginContext
} from "@bandit/api/sdk";
import cleanSweepPlugin from "@bandit/plugins/cleanSweep";
import { createCleanSweepController } from "@bandit/plugins/cleanSweep/controller";
import { createDeletionQueue, PersistedDeletionJob } from "@bandit/services/deletionQueue";
import {
    formatMessagesAsCsv,
    formatMessagesAsJson,
    formatMessagesAsText,
    LOCAL_ARCHIVE_DISCLAIMER
} from "@bandit/services/exportService";
import { matchesCleanupFilters, scanMessageHistory } from "@bandit/services/messageScanner";
import { createMemoryStorageBackend } from "@bandit/storage/pluginStorage";

const ME = "111111111111111111";
const OTHER = "222222222222222222";

const noopSleep = async () => true;

function makeHistoryMessage(overrides: Partial<BanditHistoryMessage> = {}): BanditHistoryMessage {
    return {
        id: "900000000000000001",
        channelId: "500000000000000001",
        guildId: "400000000000000001",
        authorId: ME,
        content: "hello world",
        timestamp: 1_700_000_000_000,
        type: 0,
        pinned: false,
        attachments: [],
        ...overrides
    };
}

describe("CleanSweep scanning & filtering", () => {
    it("strictly includes own messages and excludes other users' messages", () => {
        const own = makeHistoryMessage({ authorId: ME });
        const other = makeHistoryMessage({ authorId: OTHER });

        assert.equal(matchesCleanupFilters(own, ME, {}).matched, true);
        assert.equal(matchesCleanupFilters(other, ME, {}).matched, false);
    });

    it("filters by date range, keywords, attachments, links, message type, and flags non-deletable system messages", () => {
        const msg = makeHistoryMessage({
            content: "Check https://example.com for invoice",
            timestamp: 1_700_005_000_000,
            type: 19,
            attachments: [{ id: "1", filename: "receipt.pdf", url: "https://cdn.example/receipt.pdf" }]
        });

        assert.equal(
            matchesCleanupFilters(msg, ME, {
                startTimestamp: 1_700_000_000_000,
                endTimestamp: 1_700_010_000_000,
                keywords: ["invoice"],
                onlyWithAttachments: true,
                onlyWithLinks: true,
                messageType: "reply"
            }).matched,
            true
        );

        // Date out of range
        assert.equal(
            matchesCleanupFilters(msg, ME, { startTimestamp: 1_700_009_000_000 }).matched,
            false
        );

        // Keyword mismatch
        assert.equal(
            matchesCleanupFilters(msg, ME, { keywords: ["nonexistent"] }).matched,
            false
        );

        // Attachment filter rejects text-only message
        assert.equal(
            matchesCleanupFilters(makeHistoryMessage({ attachments: [] }), ME, { onlyWithAttachments: true }).matched,
            false
        );

        // System message (e.g. call/pin event type 6) is reported as unprocessable
        const systemRes = matchesCleanupFilters(makeHistoryMessage({ type: 6 }), ME, {});
        assert.equal(systemRes.matched, false);
        assert.match(systemRes.unprocessableReason ?? "", /cannot be deleted/);
    });

    it("scans channels and DMs read-only, excludes other participant in DM, reports inaccessible locations, and handles empty results", async () => {
        const guildChannel: BanditChannelInfo = {
            id: "ch-1",
            name: "#general",
            guildId: "g-1",
            guildName: "Test Guild",
            isDm: false,
            accessible: true
        };
        const lockedChannel: BanditChannelInfo = {
            id: "ch-locked",
            name: "#staff-only",
            guildId: "g-1",
            guildName: "Test Guild",
            isDm: false,
            accessible: false,
            inaccessibleReason: "Missing View Channel permission."
        };
        const dmChannel: BanditChannelInfo = {
            id: "dm-1",
            name: "@friend",
            guildId: null,
            isDm: true,
            accessible: true
        };

        const pages: Record<string, BanditHistoryMessage[]> = {
            "ch-1": [
                makeHistoryMessage({ id: "m-1", channelId: "ch-1", authorId: ME, content: "my server msg" }),
                makeHistoryMessage({ id: "m-2", channelId: "ch-1", authorId: OTHER, content: "other server msg" })
            ],
            "dm-1": [
                makeHistoryMessage({ id: "m-3", channelId: "dm-1", guildId: null, authorId: ME, content: "my dm msg" }),
                makeHistoryMessage({ id: "m-4", channelId: "dm-1", guildId: null, authorId: OTHER, content: "friend dm msg" })
            ]
        };

        const result = await scanMessageHistory({
            currentUserId: ME,
            locations: [guildChannel, lockedChannel, dmChannel],
            filters: {},
            fetchHistoryPage: async channelId => ({ ok: true, messages: pages[channelId] ?? [] }),
            sleep: noopSleep
        });

        assert.equal(result.cancelled, false);
        assert.equal(result.scannedLocations.length, 2);
        assert.equal(result.inaccessibleLocations.length, 1);
        assert.equal(result.inaccessibleLocations[0].channelId, "ch-locked");
        assert.equal(result.messagesScanned, 4);
        assert.deepEqual(result.matches.map(m => m.id).sort(), ["m-1", "m-3"]);

        // Empty scan returns 0 matches cleanly
        const emptyResult = await scanMessageHistory({
            currentUserId: ME,
            locations: [guildChannel],
            filters: { keywords: ["no-match-anywhere"] },
            fetchHistoryPage: async channelId => ({ ok: true, messages: pages[channelId] ?? [] }),
            sleep: noopSleep
        });
        assert.equal(emptyResult.matches.length, 0);
    });
});

describe("CleanSweep deletion queue, rate limits, pause/cancel & recovery", () => {
    it("handles HTTP 429 retry_after, 404 already-gone, 403 partial failures, and bounded retries without deleting other users", async () => {
        const attempts: Record<string, number> = {};
        const sleptMs: number[] = [];

        const queue = createDeletionQueue({
            getCurrentUserId: () => ME,
            postSuccessDelayMs: 0,
            sleep: async ms => {
                sleptMs.push(ms);
                return true;
            },
            deleteOwnMessage: async (_ch, messageId): Promise<BanditDeleteMessageResult> => {
                attempts[messageId] = (attempts[messageId] ?? 0) + 1;
                if (messageId === "m-rate") {
                    if (attempts[messageId] === 1) {
                        return { ok: false, status: 429, retryAfterMs: 1200, error: "Too Many Requests" };
                    }
                    return { ok: true, status: 204 };
                }
                if (messageId === "m-gone") {
                    return { ok: false, status: 404, error: "Unknown Message" };
                }
                if (messageId === "m-forbid") {
                    return { ok: false, status: 403, error: "Missing Access" };
                }
                if (messageId === "m-net") {
                    return { ok: false, status: 503, error: "Service Unavailable" };
                }
                return { ok: true, status: 204 };
            }
        });

        const startRes = await queue.startJob({
            id: "job-1",
            name: "Mixed Outcome Job",
            mode: "selective",
            locations: ["#general"],
            scannedCount: 5,
            items: [
                { messageId: "m-rate", channelId: "ch-1", authorId: ME, locationLabel: "#general" },
                { messageId: "m-gone", channelId: "ch-1", authorId: ME, locationLabel: "#general" },
                { messageId: "m-forbid", channelId: "ch-1", authorId: ME, locationLabel: "#general" },
                { messageId: "m-net", channelId: "ch-1", authorId: ME, locationLabel: "#general" },
                { messageId: "m-other", channelId: "ch-1", authorId: OTHER, locationLabel: "#general" }
            ]
        });
        assert.equal(startRes.ok, true);
        await queue.waitUntilIdle();

        const snap = queue.getSnapshot()!;
        assert.equal(snap.status, "completed_with_errors");
        assert.equal(snap.deletedCount, 1);
        assert.equal(snap.alreadyGoneCount, 1);
        assert.equal(snap.failedCount, 3);
        // Verified actual 429 retry_after (1200 + 250 buffer = 1450ms) was honored
        assert.ok(sleptMs.includes(1450));
        // Bounded retries on 503 (max 3), never retried on 403, never called for OTHER author
        assert.equal(attempts["m-net"], 3);
        assert.equal(attempts["m-forbid"], 1);
        assert.equal(attempts["m-other"], undefined);
    });

    it("supports pause/resume, cancellation, duplicate job prevention, and restart recovery", async () => {
        let persisted: PersistedDeletionJob | null = null;
        let deletedCount = 0;

        const queue = createDeletionQueue({
            getCurrentUserId: () => ME,
            postSuccessDelayMs: 50,
            persistJob: async job => {
                persisted = job;
            },
            deleteOwnMessage: async () => {
                deletedCount += 1;
                return { ok: true, status: 204 };
            }
        });

        const items = [
            { messageId: "m-1", channelId: "ch-1", authorId: ME, locationLabel: "#general" },
            { messageId: "m-2", channelId: "ch-1", authorId: ME, locationLabel: "#general" },
            { messageId: "m-3", channelId: "ch-1", authorId: ME, locationLabel: "#general" }
        ];

        assert.equal(
            (await queue.startJob({ id: "j-1", name: "Pause Test", mode: "all", locations: ["#general"], scannedCount: 3, items })).ok,
            true
        );

        // Duplicate active job must be blocked
        const dup = await queue.startJob({ id: "j-2", name: "Dup", mode: "all", locations: ["#general"], scannedCount: 1, items });
        assert.equal(dup.ok, false);
        assert.match(dup.error ?? "", /already in progress/);

        await queue.pause();
        assert.equal(queue.getSnapshot()?.status, "paused");
        assert.ok(persisted !== null);

        // Simulate restart into a fresh queue instance
        const recovered = createDeletionQueue({
            getCurrentUserId: () => ME,
            postSuccessDelayMs: 0,
            sleep: noopSleep,
            deleteOwnMessage: async () => {
                deletedCount += 1;
                return { ok: true, status: 204 };
            }
        });
        recovered.restoreJob(persisted!);
        assert.equal(recovered.getSnapshot()?.status, "paused");

        await recovered.resume();
        await recovered.waitUntilIdle();
        assert.equal(recovered.getSnapshot()?.status, "completed");
        assert.equal(recovered.getSnapshot()?.deletedCount, 3);

        // Cancellation test
        const cancelQueue = createDeletionQueue({
            getCurrentUserId: () => ME,
            postSuccessDelayMs: 100,
            deleteOwnMessage: async () => ({ ok: true, status: 204 })
        });
        await cancelQueue.startJob({ id: "j-cancel", name: "Cancel Test", mode: "all", locations: ["#general"], scannedCount: 3, items });
        await cancelQueue.cancel();
        assert.equal(cancelQueue.getSnapshot()?.status, "cancelled");
        assert.ok(deletedCount >= 3);
    });
});

describe("CleanSweep local exports & controller end-to-end", () => {
    it("produces valid JSON, RFC-4180 CSV, and Plain Text archives with local-only disclaimer", () => {
        const entry = {
            id: "m-exp-1",
            channelId: "ch-1",
            channelName: "#privacy",
            guildId: "g-1",
            guildName: "Bandit HQ",
            isDm: false,
            authorId: ME,
            content: 'Line 1, "quoted"\nLine 2',
            timestamp: 1_700_000_000_000,
            type: 0,
            pinned: false,
            attachments: [{ id: "att-1", filename: "doc.txt", url: "https://cdn.example/doc.txt" }]
        };

        const json = JSON.parse(formatMessagesAsJson([entry]));
        assert.equal(json.count, 1);
        assert.equal(json.disclaimer, LOCAL_ARCHIVE_DISCLAIMER);
        assert.equal(json.messages[0].attachments[0].filename, "doc.txt");

        const csv = formatMessagesAsCsv([entry]);
        assert.ok(csv.includes('"Line 1, ""quoted""\nLine 2"'));
        assert.ok(csv.includes("doc.txt (https://cdn.example/doc.txt)"));

        const txt = formatMessagesAsText([entry]);
        assert.ok(txt.includes(LOCAL_ARCHIVE_DISCLAIMER));
        assert.ok(txt.includes("Bandit HQ / #privacy"));
    });

    it("enforces explicit confirmation, runs full scan->deselect->export->delete flow, and stores content-free job history", async () => {
        const deletedIds: string[] = [];
        const storageBackend = createMemoryStorageBackend();

        const runtimeAdapter: BanditPluginRuntimeAdapter = {
            showNotification: () => { },
            subscribeEvent: () => () => { },
            getCurrentUserId: () => ME,
            getChannel: () => null,
            listGuilds: () => [{ id: "g-1", name: "Bandit HQ" }],
            listGuildChannels: () => [{ id: "ch-1", name: "#general", guildId: "g-1", guildName: "Bandit HQ", isDm: false, accessible: true }],
            listDmChannels: () => [],
            fetchHistoryPage: async () => ({
                ok: true,
                messages: [
                    makeHistoryMessage({ id: "m-keep", channelId: "ch-1", authorId: ME, content: "SECRET_CONTENT_DO_NOT_LOG" }),
                    makeHistoryMessage({ id: "m-del", channelId: "ch-1", authorId: ME, content: "SECRET_DELETE_ME" })
                ]
            }),
            deleteOwnMessage: async (_ch, messageId) => {
                deletedIds.push(messageId);
                return { ok: true, status: 204 };
            }
        };

        const ctx = createBanditPluginContext({
            definition: cleanSweepPlugin,
            storageBackend,
            runtimeAdapter,
            getGrantedPermissions: () => cleanSweepPlugin.manifest.permissions.map(p => p.permission),
            getSettings: () => ({ maxPagesPerChannel: 5, notifyOnComplete: false }),
            setSetting: () => { },
            subscribeSettingChanges: () => () => { },
            registerCleanup: () => { }
        });

        const controller = await createCleanSweepController(ctx, { sleep: noopSleep, postSuccessDelayMs: 0 });
        const scanRes = await controller.startScan({
            mode: "channel",
            jobName: "Audit Sweep",
            locations: controller.listGuildChannels("g-1"),
            filters: {}
        });
        assert.equal(scanRes.ok, true);
        // Scanning must never delete anything
        assert.equal(deletedIds.length, 0);

        // Deselect one message before deletion
        controller.toggleMessageSelection("m-keep");
        assert.equal(controller.getState().selectedMessageIds.size, 1);

        // Export before deletion
        const exp = controller.exportSelected("json");
        assert.equal(exp.ok, true);

        // Unconfirmed deletion must be rejected
        const unconfirmed = await controller.startDeletion(false);
        assert.equal(unconfirmed.ok, false);

        // Confirmed deletion deletes only selected message
        const confirmed = await controller.startDeletion(true);
        assert.equal(confirmed.ok, true);

        // Wait briefly for microtask queue completion
        await new Promise(resolve => setTimeout(resolve, 20));
        assert.deepEqual(deletedIds, ["m-del"]);

        const state = controller.getState();
        assert.equal(state.history.length, 1);
        assert.equal(state.history[0].deletedCount, 1);
        assert.equal(state.history[0].exportedFormat, "json");

        // Verify persisted history does NOT retain raw message content
        const serializedHistory = JSON.stringify(state.history);
        assert.equal(serializedHistory.includes("SECRET_DELETE_ME"), false);
        assert.equal(serializedHistory.includes("SECRET_CONTENT_DO_NOT_LOG"), false);

        await controller.dispose();
    });
});
