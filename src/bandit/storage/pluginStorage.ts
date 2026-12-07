/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export interface BanditStorageBackend {
    get<T = unknown>(key: string): Promise<T | undefined>;
    set(key: string, value: unknown): Promise<void>;
    remove(key: string): Promise<void>;
    keys(): Promise<string[]>;
}

export interface BanditPluginStorage {
    readonly pluginId: string;
    get<T = unknown>(key: string): Promise<T | undefined>;
    set(key: string, value: unknown): Promise<void>;
    remove(key: string): Promise<void>;
    keys(): Promise<string[]>;
    clear(): Promise<void>;
    exportData(): Promise<Record<string, unknown>>;
    migrate(
        targetVersion: number,
        migrator: (fromVersion: number, storage: Omit<BanditPluginStorage, "migrate">) => Promise<void> | void
    ): Promise<number>;
}

const SCHEMA_VERSION_KEY = "__schemaVersion";

function getPluginStoragePrefix(pluginId: string): string {
    return `plugin:${pluginId}:`;
}

function validateStorageKey(key: string): string {
    if (typeof key !== "string" || !key.trim()) {
        throw new Error("Plugin storage key must be a non-empty string.");
    }
    if (key.includes("..")) {
        throw new Error("Plugin storage key must not contain path traversal segments.");
    }
    return key;
}

/**
 * Creates an in-memory storage backend for deterministic tests and local tools.
 */
export function createMemoryStorageBackend(): BanditStorageBackend {
    const store = new Map<string, unknown>();

    return {
        get: async <T = unknown>(key: string) => {
            if (!store.has(key)) return undefined;
            return structuredClone(store.get(key)) as T;
        },
        set: async (key: string, value: unknown) => {
            store.set(key, structuredClone(value));
        },
        remove: async (key: string) => {
            store.delete(key);
        },
        keys: async () => Array.from(store.keys())
    };
}

/**
 * Creates a strictly namespaced storage handle for a specific Bandit plugin.
 */
export function createPluginStorage(
    pluginId: string,
    backend: BanditStorageBackend,
    assertAccess?: () => void
): BanditPluginStorage {
    const prefix = getPluginStoragePrefix(pluginId);

    const scopedKey = (key: string) => prefix + validateStorageKey(key);

    const base: Omit<BanditPluginStorage, "migrate"> = {
        pluginId,
        async get<T = unknown>(key: string) {
            assertAccess?.();
            return backend.get<T>(scopedKey(key));
        },
        async set(key: string, value: unknown) {
            assertAccess?.();
            await backend.set(scopedKey(key), value);
        },
        async remove(key: string) {
            assertAccess?.();
            await backend.remove(scopedKey(key));
        },
        async keys() {
            assertAccess?.();
            const all = await backend.keys();
            return all
                .filter(k => k.startsWith(prefix) && k !== prefix + SCHEMA_VERSION_KEY)
                .map(k => k.slice(prefix.length));
        },
        async clear() {
            assertAccess?.();
            const all = await backend.keys();
            const owned = all.filter(k => k.startsWith(prefix));
            await Promise.all(owned.map(k => backend.remove(k)));
        },
        async exportData() {
            assertAccess?.();
            const all = await backend.keys();
            const owned = all.filter(k => k.startsWith(prefix));
            const out: Record<string, unknown> = {};
            for (const fullKey of owned) {
                out[fullKey.slice(prefix.length)] = await backend.get(fullKey);
            }
            return out;
        }
    };

    return {
        ...base,
        async migrate(targetVersion, migrator) {
            assertAccess?.();
            if (!Number.isInteger(targetVersion) || targetVersion < 1) {
                throw new Error("Storage migration targetVersion must be a positive integer.");
            }

            const current = (await backend.get<number>(prefix + SCHEMA_VERSION_KEY)) ?? 0;
            if (current >= targetVersion) return current;

            await migrator(current, base);
            await backend.set(prefix + SCHEMA_VERSION_KEY, targetVersion);
            return targetVersion;
        }
    };
}

/**
 * Purges all namespaced storage entries belonging to a plugin.
 */
export async function purgePluginStorage(
    pluginId: string,
    backend: BanditStorageBackend
): Promise<number> {
    const prefix = getPluginStoragePrefix(pluginId);
    const all = await backend.keys();
    const owned = all.filter(k => k.startsWith(prefix));
    await Promise.all(owned.map(k => backend.remove(k)));
    return owned.length;
}

/**
 * Counts how many user-visible keys a plugin currently stores.
 */
export async function countPluginStorageKeys(
    pluginId: string,
    backend: BanditStorageBackend
): Promise<number> {
    const prefix = getPluginStoragePrefix(pluginId);
    const all = await backend.keys();
    return all.filter(k => k.startsWith(prefix) && k !== prefix + SCHEMA_VERSION_KEY).length;
}
