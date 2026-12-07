/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as DataStore from "@api/DataStore";
import { createBanditLogger } from "@bandit/core/logger";
import { BanditPermission } from "@bandit/permissions/types";
import type { BanditStorageBackend } from "@bandit/storage/pluginStorage";
import { debounce } from "@shared/debounce";
import { SettingsStore } from "@shared/SettingsStore";
import { mergeDefaults } from "@utils/mergeDefaults";
import { useEffect, useReducer } from "@webpack/common";

export interface BanditPluginState {
    enabled: boolean;
    settings: Record<string, unknown>;
    grantedPermissions: BanditPermission[];
    installedAt?: number;
    pendingRestart?: boolean;
}

export interface BanditConfig {
    schemaVersion: 1;
    privacy: {
        localDiagnosticsEnabled: boolean;
    };
    plugins: Record<string, BanditPluginState>;
}

const CONFIG_KEY = "bandit:config";
const logger = createBanditLogger("Storage");

const DEFAULT_BANDIT_CONFIG: BanditConfig = {
    schemaVersion: 1,
    privacy: {
        localDiagnosticsEnabled: false
    },
    plugins: {}
};

let banditStoreInstance: DataStore.UseStore | undefined;

function getBanditDataStore(): DataStore.UseStore {
    if (!banditStoreInstance) {
        banditStoreInstance = DataStore.createStore(
            !IS_REPORTER ? "BanditData" : "BanditDataReporter",
            "BanditStore"
        );
    }

    return banditStoreInstance;
}

const initialConfig: BanditConfig = structuredClone(DEFAULT_BANDIT_CONFIG);

export const BanditConfigStore = new SettingsStore<BanditConfig>(initialConfig);

export const BanditConfig = BanditConfigStore.store;

const persistConfig = debounce(async () => {
    if (IS_REPORTER) return;

    try {
        await DataStore.set(CONFIG_KEY, structuredClone(BanditConfigStore.plain), getBanditDataStore());
    } catch (err) {
        logger.error("Failed to persist Bandit configuration", err);
    }
}, 250);

if (!IS_REPORTER) {
    BanditConfigStore.addGlobalChangeListener(() => {
        persistConfig();
    });
}

let hydrationPromise: Promise<BanditConfig> | null = null;

/**
 * Hydrates Bandit's configuration store from its dedicated IndexedDB database.
 */
export function hydrateBanditConfig(): Promise<BanditConfig> {
    if (IS_REPORTER) return Promise.resolve(BanditConfigStore.plain);
    if (hydrationPromise) return hydrationPromise;

    hydrationPromise = (async () => {
        try {
            const stored = await DataStore.get<Partial<BanditConfig>>(CONFIG_KEY, getBanditDataStore());
            if (stored && typeof stored === "object") {
                const next = structuredClone(stored) as BanditConfig;
                mergeDefaults(next, structuredClone(DEFAULT_BANDIT_CONFIG));
                BanditConfigStore.setData(next);
            }
        } catch (err) {
            logger.error("Failed to hydrate Bandit configuration", err);
        }

        return BanditConfigStore.plain;
    })();

    return hydrationPromise;
}

/**
 * React hook subscribed to Bandit configuration changes.
 */
export function useBanditConfig(paths?: string[]): BanditConfig {
    const [, forceUpdate] = useReducer(() => ({}), {});

    useEffect(() => {
        if (paths?.length) {
            for (const p of paths) {
                if (p.endsWith(".*")) {
                    BanditConfigStore.addPrefixChangeListener(p.slice(0, -2), forceUpdate);
                } else {
                    BanditConfigStore.addChangeListener(p, forceUpdate);
                }
            }

            return () => {
                for (const p of paths) {
                    if (p.endsWith(".*")) {
                        BanditConfigStore.removePrefixChangeListener(p.slice(0, -2), forceUpdate);
                    } else {
                        BanditConfigStore.removeChangeListener(p, forceUpdate);
                    }
                }
            };
        }

        BanditConfigStore.addGlobalChangeListener(forceUpdate);
        return () => BanditConfigStore.removeGlobalChangeListener(forceUpdate);
    }, [paths]);

    return BanditConfigStore.store;
}

/**
 * Reads a key from Bandit's isolated IndexedDB store.
 */
export function getBanditStorageItem<T = unknown>(key: string): Promise<T | undefined> {
    return DataStore.get<T>(key, getBanditDataStore());
}

/**
 * Writes a key into Bandit's isolated IndexedDB store.
 */
export function setBanditStorageItem(key: string, value: unknown): Promise<void> {
    return DataStore.set(key, value, getBanditDataStore());
}

/**
 * Deletes a key from Bandit's isolated IndexedDB store.
 */
export function deleteBanditStorageItem(key: string): Promise<void> {
    return DataStore.del(key, getBanditDataStore());
}

/**
 * Lists all keys stored in Bandit's isolated IndexedDB store.
 */
export function listBanditStorageKeys(): Promise<IDBValidKey[]> {
    return DataStore.keys(getBanditDataStore());
}

/**
 * Storage backend backed by Bandit's isolated IndexedDB database.
 */
export const banditIndexedDbBackend: BanditStorageBackend = {
    get: <T = unknown>(key: string) => getBanditStorageItem<T>(key),
    set: (key: string, value: unknown) => setBanditStorageItem(key, value),
    remove: (key: string) => deleteBanditStorageItem(key),
    keys: async () => (await listBanditStorageKeys()).map(String)
};

/**
 * Exports all local Bandit storage entries as a formatted JSON snapshot.
 */
export async function exportBanditStorage(): Promise<string> {
    const entries = await DataStore.entries<IDBValidKey, unknown>(getBanditDataStore());
    const data = Object.fromEntries(entries.map(([k, v]) => [String(k), v]));

    return JSON.stringify({
        exportedAt: new Date().toISOString(),
        schemaVersion: 1,
        entries: data
    }, null, 4);
}

/**
 * Clears all Bandit-owned local storage and resets runtime Bandit configuration to defaults.
 */
export async function clearBanditStorage(): Promise<void> {
    await DataStore.clear(getBanditDataStore());
    BanditConfigStore.setData(structuredClone(DEFAULT_BANDIT_CONFIG));
}
