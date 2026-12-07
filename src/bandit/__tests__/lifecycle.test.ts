/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createBanditPluginManager, createMemoryStateAdapter } from "@bandit/api/lifecycle";
import { defineBanditPlugin } from "@bandit/api/sdk";
import { createMemoryStorageBackend } from "@bandit/storage/pluginStorage";

describe("Bandit native plugin lifecycle manager", () => {
    it("rejects duplicate plugin IDs and incompatible Bandit versions", () => {
        const manager = createBanditPluginManager({ banditVersion: "0.2.0-alpha.1" });
        const plugin = defineBanditPlugin({
            id: "test.alpha",
            name: "Alpha",
            description: "First test plugin",
            version: "1.0.0",
            author: "Tester"
        });

        assert.equal(manager.register(plugin).ok, true);
        const duplicate = manager.register(plugin);
        assert.equal(duplicate.ok, false);
        assert.match(duplicate.error ?? "", /Duplicate/);

        const futurePlugin = defineBanditPlugin({
            id: "test.future",
            name: "Future",
            description: "Requires newer Bandit",
            version: "1.0.0",
            author: "Tester",
            minBanditVersion: "9.0.0"
        });
        assert.equal(manager.register(futurePlugin).ok, false);
    });

    it("gates sensitive permissions until explicitly approved and stops plugin on revoke", async () => {
        const manager = createBanditPluginManager({ banditVersion: "0.2.0-alpha.1" });
        let starts = 0;
        let cleanups = 0;

        manager.register(defineBanditPlugin({
            id: "test.sensitive",
            name: "Sensitive Plugin",
            description: "Needs message delete permission",
            version: "1.0.0",
            author: "Tester",
            permissions: [
                { permission: "messages.delete.own", reason: "Delete expired messages" }
            ],
            start(ctx) {
                starts += 1;
                ctx.onCleanup(() => {
                    cleanups += 1;
                });
            }
        }));

        const blocked = await manager.enable("test.sensitive");
        assert.equal(blocked.ok, false);
        assert.equal(blocked.missingPermissions?.length, 1);
        assert.equal(starts, 0);

        manager.grantPermissions("test.sensitive", ["messages.delete.own"]);
        const enabled = await manager.enable("test.sensitive");
        assert.equal(enabled.ok, true);
        assert.equal(starts, 1);
        assert.equal(manager.getPlugin("test.sensitive")?.status, "active");

        await manager.revokePermission("test.sensitive", "messages.delete.own");
        assert.equal(cleanups, 1);
        assert.equal(manager.getPlugin("test.sensitive")?.started, false);
        assert.equal(manager.getPlugin("test.sensitive")?.enabled, false);
    });

    it("isolates startup errors and still runs cleanups registered before failure", async () => {
        const manager = createBanditPluginManager({ banditVersion: "0.2.0-alpha.1" });
        let cleanedUp = false;

        manager.register(defineBanditPlugin({
            id: "test.failing",
            name: "Failing Plugin",
            description: "Throws during start",
            version: "1.0.0",
            author: "Tester",
            start(ctx) {
                ctx.onCleanup(() => {
                    cleanedUp = true;
                });
                throw new Error("Simulated boom");
            }
        }));

        const res = await manager.enable("test.failing");
        assert.equal(res.ok, false);
        assert.match(res.error ?? "", /Simulated boom/);
        assert.equal(cleanedUp, true);

        const snap = manager.getPlugin("test.failing");
        assert.equal(snap?.status, "error");
        assert.equal(snap?.started, false);
        assert.equal(snap?.enabled, false);
    });

    it("resolves dependencies in order, blocks disabling active dependencies, and detects cycles", async () => {
        const manager = createBanditPluginManager({ banditVersion: "0.2.0-alpha.1" });
        const order: string[] = [];

        manager.register(defineBanditPlugin({
            id: "dep.base",
            name: "Base",
            description: "Base dependency",
            version: "1.2.0",
            author: "Tester",
            start() {
                order.push("base");
            }
        }));

        manager.register(defineBanditPlugin({
            id: "dep.child",
            name: "Child",
            description: "Depends on base",
            version: "1.0.0",
            author: "Tester",
            dependencies: [{ id: "dep.base", minVersion: "1.0.0" }],
            start() {
                order.push("child");
            }
        }));

        const res = await manager.enable("dep.child");
        assert.equal(res.ok, true);
        assert.deepEqual(order, ["base", "child"]);

        const disableBase = await manager.disable("dep.base");
        assert.equal(disableBase.ok, false);
        assert.match(disableBase.error ?? "", /required by/);

        manager.register(defineBanditPlugin({
            id: "cycle.a",
            name: "Cycle A",
            description: "Cycle test A",
            version: "1.0.0",
            author: "Tester",
            dependencies: ["cycle.b"]
        }));
        manager.register(defineBanditPlugin({
            id: "cycle.b",
            name: "Cycle B",
            description: "Cycle test B",
            version: "1.0.0",
            author: "Tester",
            dependencies: ["cycle.a"]
        }));

        const cycleRes = await manager.enable("cycle.a");
        assert.equal(cycleRes.ok, false);
        assert.match(cycleRes.error ?? "", /Circular dependency/);
    });

    it("persists state across restarts and purges storage on uninstall", async () => {
        const stateAdapter = createMemoryStateAdapter();
        const storageBackend = createMemoryStorageBackend();

        const pluginDef = defineBanditPlugin({
            id: "test.removable",
            name: "Removable",
            description: "Stores data and can be uninstalled",
            version: "1.0.0",
            author: "Tester",
            permissions: ["storage.local"],
            async start(ctx) {
                await ctx.storage.set("marker", "saved");
            }
        });

        const firstRun = createBanditPluginManager({
            banditVersion: "0.2.0-alpha.1",
            stateAdapter,
            storageBackend
        });
        firstRun.register(pluginDef, { source: "local", removable: true });
        assert.equal((await firstRun.enable("test.removable")).ok, true);
        assert.equal(await storageBackend.get("plugin:test.removable:marker"), "saved");

        const secondRun = createBanditPluginManager({
            banditVersion: "0.2.0-alpha.1",
            stateAdapter,
            storageBackend
        });
        secondRun.register(pluginDef, { source: "local", removable: true });
        await secondRun.startEnabledPlugins();
        assert.equal(secondRun.getPlugin("test.removable")?.started, true);

        const removed = await secondRun.unregister("test.removable", { purgeStorage: true });
        assert.equal(removed.ok, true);
        assert.equal(secondRun.getPlugin("test.removable"), null);
        assert.equal(await storageBackend.get("plugin:test.removable:marker"), undefined);
    });
});
