/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    countPluginStorageKeys,
    createMemoryStorageBackend,
    createPluginStorage,
    purgePluginStorage
} from "@bandit/storage/pluginStorage";

describe("Bandit plugin namespaced storage", () => {
    it("isolates keys between different plugins", async () => {
        const backend = createMemoryStorageBackend();
        const alpha = createPluginStorage("plugin.alpha", backend);
        const beta = createPluginStorage("plugin.beta", backend);

        await alpha.set("token", "alpha-value");
        await beta.set("token", "beta-value");

        assert.equal(await alpha.get("token"), "alpha-value");
        assert.equal(await beta.get("token"), "beta-value");
        assert.deepEqual(await alpha.keys(), ["token"]);
        assert.deepEqual(await beta.keys(), ["token"]);

        await alpha.clear();
        assert.equal(await alpha.get("token"), undefined);
        assert.equal(await beta.get("token"), "beta-value");
    });

    it("runs schema migrations once and supports export and purge", async () => {
        const backend = createMemoryStorageBackend();
        const storage = createPluginStorage("plugin.migrated", backend);

        let migrationRuns = 0;
        const v1 = await storage.migrate(1, async (from, s) => {
            assert.equal(from, 0);
            migrationRuns += 1;
            await s.set("items", [1, 2]);
        });
        assert.equal(v1, 1);
        assert.equal(migrationRuns, 1);

        // Re-running with same targetVersion must be a no-op
        await storage.migrate(1, async () => {
            migrationRuns += 1;
        });
        assert.equal(migrationRuns, 1);

        assert.equal(await countPluginStorageKeys("plugin.migrated", backend), 1);
        const exported = await storage.exportData();
        assert.deepEqual(exported.items, [1, 2]);

        const purged = await purgePluginStorage("plugin.migrated", backend);
        assert.ok(purged >= 2);
        assert.equal(await countPluginStorageKeys("plugin.migrated", backend), 0);
    });
});
