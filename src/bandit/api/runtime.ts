/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createDiscordRuntimeAdapter } from "@bandit/api/discordBridge";
import {
    BanditPersistedPluginRecord,
    BanditPluginSnapshot,
    BanditPluginStateAdapter,
    createBanditPluginManager
} from "@bandit/api/lifecycle";
import { BANDIT_VERSION } from "@bandit/core/constants";
import { BanditConfigStore, banditIndexedDbBackend } from "@bandit/storage/store";
import { useEffect, useState } from "@webpack/common";

const configStateAdapter: BanditPluginStateAdapter = {
    get(pluginId) {
        return BanditConfigStore.plain.plugins[pluginId] as BanditPersistedPluginRecord | undefined;
    },
    set(pluginId, state) {
        BanditConfigStore.store.plugins[pluginId] = structuredClone(state);
    },
    remove(pluginId) {
        delete BanditConfigStore.store.plugins[pluginId];
    },
    getAll() {
        return structuredClone(BanditConfigStore.plain.plugins) as Record<string, BanditPersistedPluginRecord>;
    }
};

/**
 * Live Bandit native plugin lifecycle manager instance.
 */
export const BanditPluginManager = createBanditPluginManager({
    banditVersion: BANDIT_VERSION,
    stateAdapter: configStateAdapter,
    storageBackend: banditIndexedDbBackend,
    runtimeAdapter: createDiscordRuntimeAdapter()
});

/**
 * React hook returning a live snapshot list of all registered Bandit-native plugins.
 */
export function useBanditPlugins(): BanditPluginSnapshot[] {
    const [plugins, setPlugins] = useState<BanditPluginSnapshot[]>(() => BanditPluginManager.listPlugins());

    useEffect(() => {
        const sync = () => setPlugins(BanditPluginManager.listPlugins());
        sync();
        return BanditPluginManager.subscribe(sync);
    }, []);

    return plugins;
}
