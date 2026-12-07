/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    AutoDeleteConfig,
    AutoDeleteQueuedItem,
    computeExpirationMs,
    createAutoDeleteScheduler,
    shouldAutoDeleteMessage
} from "@bandit/plugins/autoDelete/scheduler";
import type { BanditMessageCreateEvent } from "@bandit/sdk";

const BASE_CONFIG: AutoDeleteConfig = {
    paused: false,
    expirationUnit: "minutes",
    expirationValue: 5,
    minDeleteDelayMs: 1000,
    enableInDms: false,
    allowedGuildIds: "",
    excludedGuildIds: "",
    allowedChannelIds: "",
    excludedChannelIds: "",
    skipPinned: true,
    skipAttachments: false
};

function makeMessage(overrides: Partial<BanditMessageCreateEvent> = {}): BanditMessageCreateEvent {
    return {
        id: "100000000000000001",
        channelId: "200000000000000001",
        guildId: "300000000000000001",
        authorId: "400000000000000001",
        content: "hello",
        pinned: false,
        hasAttachments: false,
        timestamp: 10_000,
        ...overrides
    };
}

describe("AutoDelete first-party plugin scheduler", () => {
    it("enforces ownership, DM, server, channel, and exclusion rules", () => {
        const me = "400000000000000001";

        // Never delete other users' messages
        assert.equal(shouldAutoDeleteMessage(makeMessage({ authorId: "999999999999999999" }), me, BASE_CONFIG, false), false);

        // Eligible guild message
        assert.equal(shouldAutoDeleteMessage(makeMessage(), me, BASE_CONFIG, false), true);

        // Respects skipPinned and skipAttachments
        assert.equal(shouldAutoDeleteMessage(makeMessage({ pinned: true }), me, BASE_CONFIG, false), false);
        assert.equal(
            shouldAutoDeleteMessage(makeMessage({ hasAttachments: true }), me, { ...BASE_CONFIG, skipAttachments: true }, false),
            false
        );

        // Respects DM toggle
        assert.equal(shouldAutoDeleteMessage(makeMessage({ guildId: null }), me, BASE_CONFIG, true), false);
        assert.equal(
            shouldAutoDeleteMessage(makeMessage({ guildId: null }), me, { ...BASE_CONFIG, enableInDms: true }, true),
            true
        );

        // Respects excluded & allowed guild/channel IDs
        assert.equal(
            shouldAutoDeleteMessage(makeMessage(), me, { ...BASE_CONFIG, excludedGuildIds: "300000000000000001" }, false),
            false
        );
        assert.equal(
            shouldAutoDeleteMessage(makeMessage(), me, { ...BASE_CONFIG, allowedChannelIds: "200000000000000009" }, false),
            false
        );

        assert.equal(computeExpirationMs("minutes", 10), 600_000);
        assert.equal(computeExpirationMs("hours", 2), 7_200_000);
    });

    it("processes due items, respects pause, and backs off on HTTP 429 rate limits", async () => {
        let clock = 50_000;
        let paused = false;
        let saved: AutoDeleteQueuedItem[] = [];
        let callCount = 0;

        const scheduler = createAutoDeleteScheduler({
            now: () => clock,
            getConfig: () => ({ ...BASE_CONFIG, paused }),
            saveQueue: async items => {
                saved = structuredClone(items);
            },
            deleteMessage: async () => {
                callCount += 1;
                if (callCount === 1) {
                    return { ok: false, status: 429, retryAfterMs: 3000, error: "Rate limited" };
                }
                return { ok: true, status: 204 };
            }
        });

        scheduler.start();
        await scheduler.enqueue({
            messageId: "100000000000000001",
            channelId: "200000000000000001",
            guildId: "300000000000000001",
            authorId: "400000000000000001",
            deleteAt: 40_000
        });

        // Pause prevents execution
        paused = true;
        await scheduler.processDue();
        assert.equal(callCount, 0);
        assert.equal(scheduler.getStatus().queuedCount, 1);

        // Resume -> hits 429 and retains queued item with backoff
        paused = false;
        await scheduler.processDue();
        assert.equal(callCount, 1);
        assert.equal(scheduler.getStatus().queuedCount, 1);
        assert.ok((scheduler.getStatus().rateLimitedUntil ?? 0) >= clock + 3000);

        // Advance clock past backoff -> succeeds and drains queue
        clock += 4000;
        await scheduler.processDue();
        assert.equal(callCount, 2);
        assert.equal(scheduler.getStatus().queuedCount, 0);
        assert.equal(scheduler.getStatus().deletedCount, 1);
        assert.equal(saved.length, 0);

        scheduler.stop();
    });
});
