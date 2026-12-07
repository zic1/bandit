/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import {
    BanditPluginManifest,
    satisfiesMinVersion,
    validatePluginManifest
} from "@bandit/api/manifest";
import {
    BanditPluginContext,
    BanditPluginDefinition,
    BanditPluginRuntimeAdapter,
    createBanditPluginContext,
    createNoopRuntimeAdapter
} from "@bandit/api/sdk";
import { resolvePluginSettings } from "@bandit/api/settings";
import { BANDIT_VERSION } from "@bandit/core/constants";
import { createBanditLogger } from "@bandit/core/logger";
import {
    BanditPermission,
    BanditPermissionDeclaration,
    getAutoGrantedPermissions,
    getMissingSensitivePermissions
} from "@bandit/permissions/types";
import {
    BanditStorageBackend,
    createMemoryStorageBackend,
    purgePluginStorage
} from "@bandit/storage/pluginStorage";

export type BanditPluginStatus =
    | "disabled"
    | "active"
    | "awaiting-permissions"
    | "restart-required"
    | "error";

export type BanditPluginSource = "builtin" | "local" | "external";

export interface BanditPersistedPluginRecord {
    enabled: boolean;
    settings: Record<string, unknown>;
    grantedPermissions: BanditPermission[];
    installedAt?: number;
    pendingRestart?: boolean;
}

export interface BanditPluginStateAdapter {
    get(pluginId: string): BanditPersistedPluginRecord | undefined;
    set(pluginId: string, state: BanditPersistedPluginRecord): void;
    remove(pluginId: string): void;
    getAll(): Record<string, BanditPersistedPluginRecord>;
}

export interface BanditPluginSnapshot {
    id: string;
    manifest: BanditPluginManifest;
    definition: BanditPluginDefinition;
    source: BanditPluginSource;
    removable: boolean;
    enabled: boolean;
    started: boolean;
    status: BanditPluginStatus;
    grantedPermissions: BanditPermission[];
    missingSensitivePermissions: BanditPermissionDeclaration[];
    settings: Record<string, unknown>;
    lastError: string | null;
    pendingRestart: boolean;
}

export interface BanditActionResult {
    ok: boolean;
    error?: string;
    missingPermissions?: BanditPermissionDeclaration[];
    requiresRestart?: boolean;
}

export interface RegisterPluginOptions {
    source?: BanditPluginSource;
    removable?: boolean;
}

export interface BanditPermissionAuditItem {
    pluginId: string;
    pluginName: string;
    enabled: boolean;
    declared: BanditPermissionDeclaration[];
    granted: BanditPermission[];
}

interface InternalPluginEntry {
    definition: BanditPluginDefinition;
    source: BanditPluginSource;
    removable: boolean;
    started: boolean;
    context: BanditPluginContext | null;
    cleanups: Array<() => void | Promise<void>>;
    settingListeners: Set<(key: string, value: unknown) => void>;
    lastError: string | null;
}

export interface CreatePluginManagerOptions {
    banditVersion?: string;
    stateAdapter?: BanditPluginStateAdapter;
    storageBackend?: BanditStorageBackend;
    runtimeAdapter?: BanditPluginRuntimeAdapter;
}

/**
 * Creates an in-memory plugin state adapter for unit tests.
 */
export function createMemoryStateAdapter(
    initial: Record<string, BanditPersistedPluginRecord> = {}
): BanditPluginStateAdapter {
    const map = new Map<string, BanditPersistedPluginRecord>(
        Object.entries(initial).map(([k, v]) => [k, structuredClone(v)])
    );

    return {
        get: id => map.get(id),
        set: (id, state) => {
            map.set(id, structuredClone(state));
        },
        remove: id => {
            map.delete(id);
        },
        getAll: () => Object.fromEntries(Array.from(map.entries(), ([k, v]) => [k, structuredClone(v)]))
    };
}

/**
 * Creates an independent lifecycle manager for native Bandit plugins.
 */
export function createBanditPluginManager(options: CreatePluginManagerOptions = {}) {
    const banditVersion = options.banditVersion ?? BANDIT_VERSION;
    const stateAdapter = options.stateAdapter ?? createMemoryStateAdapter();
    const storageBackend = options.storageBackend ?? createMemoryStorageBackend();
    const runtimeAdapter = options.runtimeAdapter ?? createNoopRuntimeAdapter();

    const logger = createBanditLogger("PluginLifecycle");
    const entries = new Map<string, InternalPluginEntry>();
    const listeners = new Set<() => void>();

    const notify = () => {
        for (const listener of listeners) {
            try {
                listener();
            } catch (err) {
                logger.error("Plugin manager subscriber threw an error", err);
            }
        }
    };

    const ensurePersistedState = (entry: InternalPluginEntry): BanditPersistedPluginRecord => {
        const { id } = entry.definition.manifest;
        const existing = stateAdapter.get(id);
        if (existing) {
            return {
                enabled: Boolean(existing.enabled),
                settings: resolvePluginSettings(entry.definition.settings, existing.settings),
                grantedPermissions: Array.isArray(existing.grantedPermissions) ? [...existing.grantedPermissions] : [],
                installedAt: existing.installedAt,
                pendingRestart: Boolean(existing.pendingRestart)
            };
        }

        const fresh: BanditPersistedPluginRecord = {
            enabled: false,
            settings: resolvePluginSettings(entry.definition.settings, undefined),
            grantedPermissions: getAutoGrantedPermissions(entry.definition.manifest.permissions),
            installedAt: Date.now(),
            pendingRestart: false
        };
        stateAdapter.set(id, fresh);
        return fresh;
    };

    const runCleanups = async (entry: InternalPluginEntry) => {
        const tasks = entry.cleanups.splice(0, entry.cleanups.length).reverse();
        for (const cleanup of tasks) {
            try {
                await cleanup();
            } catch (err) {
                logger.error(`Cleanup failure in plugin "${entry.definition.manifest.id}"`, err);
            }
        }
        entry.settingListeners.clear();
    };

    const resolveDependencies = (pluginId: string): { ok: true; order: string[]; } | { ok: false; error: string; } => {
        const order: string[] = [];
        const visiting = new Set<string>();
        const visited = new Set<string>();

        const visit = (id: string, chain: string[]): string | null => {
            if (visited.has(id)) return null;
            if (visiting.has(id)) {
                return `Circular dependency detected: ${[...chain, id].join(" -> ")}.`;
            }

            const entry = entries.get(id);
            if (!entry) {
                return `Missing dependency "${id}".`;
            }

            visiting.add(id);
            for (const dep of entry.definition.manifest.dependencies) {
                const depEntry = entries.get(dep.id);
                if (!depEntry) {
                    return `Plugin "${id}" requires missing dependency "${dep.id}".`;
                }

                if (dep.minVersion && !satisfiesMinVersion(depEntry.definition.manifest.version, dep.minVersion)) {
                    return `Plugin "${id}" requires "${dep.id}" >= ${dep.minVersion} (installed: ${depEntry.definition.manifest.version}).`;
                }

                const err = visit(dep.id, [...chain, id]);
                if (err) return err;
            }
            visiting.delete(id);
            visited.add(id);
            order.push(id);
            return null;
        };

        const err = visit(pluginId, []);
        if (err) return { ok: false, error: err };
        return { ok: true, order };
    };

    const getSnapshot = (id: string): BanditPluginSnapshot | null => {
        const entry = entries.get(id);
        if (!entry) return null;

        const persisted = ensurePersistedState(entry);
        const missingSensitive = getMissingSensitivePermissions(
            entry.definition.manifest.permissions,
            persisted.grantedPermissions
        );

        let status: BanditPluginStatus = "disabled";
        if (entry.lastError) {
            status = "error";
        } else if (persisted.pendingRestart) {
            status = "restart-required";
        } else if (entry.started) {
            status = "active";
        } else if (persisted.enabled && missingSensitive.length > 0) {
            status = "awaiting-permissions";
        }

        return {
            id,
            manifest: entry.definition.manifest,
            definition: entry.definition,
            source: entry.source,
            removable: entry.removable,
            enabled: persisted.enabled,
            started: entry.started,
            status,
            grantedPermissions: [...persisted.grantedPermissions],
            missingSensitivePermissions: missingSensitive,
            settings: { ...persisted.settings },
            lastError: entry.lastError,
            pendingRestart: Boolean(persisted.pendingRestart)
        };
    };

    const createContextForEntry = (entry: InternalPluginEntry): BanditPluginContext => {
        const { id } = entry.definition.manifest;

        return createBanditPluginContext({
            definition: entry.definition,
            storageBackend,
            runtimeAdapter,
            getGrantedPermissions: () => ensurePersistedState(entry).grantedPermissions,
            getSettings: () => ensurePersistedState(entry).settings,
            setSetting: (key, value) => {
                setSetting(id, key, value);
            },
            subscribeSettingChanges: listener => {
                entry.settingListeners.add(listener);
                return () => entry.settingListeners.delete(listener);
            },
            registerCleanup: fn => {
                entry.cleanups.push(fn);
            }
        });
    };

    const startEntry = async (entry: InternalPluginEntry): Promise<BanditActionResult> => {
        const { id, permissions, requiresRestart } = entry.definition.manifest;
        if (entry.started) {
            return { ok: true };
        }

        const persisted = ensurePersistedState(entry);
        const autoGranted = getAutoGrantedPermissions(permissions);
        const mergedGrants = Array.from(new Set([...persisted.grantedPermissions, ...autoGranted]));
        if (mergedGrants.length !== persisted.grantedPermissions.length) {
            persisted.grantedPermissions = mergedGrants;
            stateAdapter.set(id, persisted);
        }

        const missing = getMissingSensitivePermissions(permissions, persisted.grantedPermissions);
        if (missing.length > 0) {
            return {
                ok: false,
                error: `Plugin "${entry.definition.manifest.name}" requires approval for sensitive permissions before starting.`,
                missingPermissions: missing
            };
        }

        if (requiresRestart && persisted.pendingRestart) {
            return {
                ok: true,
                requiresRestart: true
            };
        }

        const ctx = createContextForEntry(entry);
        entry.context = ctx;
        entry.lastError = null;

        try {
            if (entry.definition.start) {
                await entry.definition.start(ctx);
            }
            entry.started = true;
            return { ok: true };
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            entry.lastError = message;
            entry.started = false;
            logger.error(`Failed to start Bandit plugin "${id}"`, err);
            await runCleanups(entry);
            entry.context = null;
            return { ok: false, error: message };
        }
    };

    const stopEntry = async (entry: InternalPluginEntry): Promise<BanditActionResult> => {
        const { id } = entry.definition.manifest;
        if (!entry.started) {
            await runCleanups(entry);
            entry.context = null;
            return { ok: true };
        }

        let stopError: string | undefined;
        try {
            if (entry.definition.stop && entry.context) {
                await entry.definition.stop(entry.context);
            }
        } catch (err) {
            stopError = err instanceof Error ? err.message : String(err);
            entry.lastError = stopError;
            logger.error(`Error while stopping Bandit plugin "${id}"`, err);
        } finally {
            await runCleanups(entry);
            entry.started = false;
            entry.context = null;
        }

        return stopError ? { ok: false, error: stopError } : { ok: true };
    };

    const register = (
        definition: BanditPluginDefinition,
        opts: RegisterPluginOptions = {}
    ): BanditActionResult => {
        const validation = validatePluginManifest(definition.rawManifest, banditVersion);
        if (!validation.ok) {
            const error = validation.errors.join(" ");
            logger.warn(`Rejected invalid Bandit plugin manifest: ${error}`);
            return { ok: false, error };
        }

        const { id } = definition.manifest;
        if (entries.has(id)) {
            const error = `Duplicate Bandit plugin id "${id}".`;
            logger.warn(error);
            return { ok: false, error };
        }

        const entry: InternalPluginEntry = {
            definition,
            source: opts.source ?? "builtin",
            removable: opts.removable ?? opts.source !== "builtin",
            started: false,
            context: null,
            cleanups: [],
            settingListeners: new Set(),
            lastError: null
        };

        entries.set(id, entry);
        ensurePersistedState(entry);
        notify();
        return { ok: true };
    };

    const enable = async (pluginId: string): Promise<BanditActionResult> => {
        const target = entries.get(pluginId);
        if (!target) {
            return { ok: false, error: `Unknown Bandit plugin "${pluginId}".` };
        }

        const depResult = resolveDependencies(pluginId);
        if (!depResult.ok) {
            target.lastError = depResult.error;
            notify();
            return { ok: false, error: depResult.error };
        }

        // Check sensitive permissions across target and any dependencies that need starting
        for (const depId of depResult.order) {
            const depEntry = entries.get(depId)!;
            const persisted = ensurePersistedState(depEntry);
            const missing = getMissingSensitivePermissions(
                depEntry.definition.manifest.permissions,
                persisted.grantedPermissions
            );
            if (missing.length > 0) {
                return {
                    ok: false,
                    error: `Plugin "${depEntry.definition.manifest.name}" requires approval for sensitive permissions.`,
                    missingPermissions: missing
                };
            }
        }

        let requiresRestart = false;
        for (const depId of depResult.order) {
            const depEntry = entries.get(depId)!;
            const persisted = ensurePersistedState(depEntry);
            persisted.enabled = true;

            if (depEntry.definition.manifest.requiresRestart && !depEntry.started) {
                persisted.pendingRestart = true;
                stateAdapter.set(depId, persisted);
                requiresRestart = true;
                continue;
            }

            stateAdapter.set(depId, persisted);
            const res = await startEntry(depEntry);
            if (!res.ok) {
                persisted.enabled = false;
                stateAdapter.set(depId, persisted);
                notify();
                return res;
            }
        }

        notify();
        return { ok: true, requiresRestart };
    };

    const disable = async (pluginId: string): Promise<BanditActionResult> => {
        const target = entries.get(pluginId);
        if (!target) {
            return { ok: false, error: `Unknown Bandit plugin "${pluginId}".` };
        }

        const activeDependents = Array.from(entries.values())
            .filter(other => {
                if (other.definition.manifest.id === pluginId) return false;
                const persisted = ensurePersistedState(other);
                return persisted.enabled && other.definition.manifest.dependencies.some(d => d.id === pluginId);
            })
            .map(other => other.definition.manifest.name);

        if (activeDependents.length > 0) {
            return {
                ok: false,
                error: `Cannot disable "${target.definition.manifest.name}" while required by: ${activeDependents.join(", ")}.`
            };
        }

        const res = await stopEntry(target);
        const persisted = ensurePersistedState(target);
        persisted.enabled = false;
        persisted.pendingRestart = target.definition.manifest.requiresRestart;
        stateAdapter.set(pluginId, persisted);
        notify();

        return {
            ok: res.ok,
            error: res.error,
            requiresRestart: target.definition.manifest.requiresRestart
        };
    };

    const reload = async (pluginId: string): Promise<BanditActionResult> => {
        const target = entries.get(pluginId);
        if (!target) {
            return { ok: false, error: `Unknown Bandit plugin "${pluginId}".` };
        }

        const persisted = ensurePersistedState(target);
        if (!persisted.enabled) {
            return { ok: false, error: `Plugin "${target.definition.manifest.name}" is disabled.` };
        }

        await stopEntry(target);
        const res = await startEntry(target);
        notify();
        return res;
    };

    const unregister = async (
        pluginId: string,
        opts: { purgeStorage?: boolean; force?: boolean; } = {}
    ): Promise<BanditActionResult> => {
        const target = entries.get(pluginId);
        if (!target) {
            return { ok: false, error: `Unknown Bandit plugin "${pluginId}".` };
        }

        if (!target.removable && !opts.force) {
            return { ok: false, error: `Built-in plugin "${target.definition.manifest.name}" cannot be uninstalled.` };
        }

        const dependents = Array.from(entries.values())
            .filter(other =>
                other.definition.manifest.id !== pluginId &&
                other.definition.manifest.dependencies.some(d => d.id === pluginId)
            )
            .map(other => other.definition.manifest.name);

        if (dependents.length > 0) {
            return {
                ok: false,
                error: `Cannot uninstall "${target.definition.manifest.name}" because it is depended on by: ${dependents.join(", ")}.`
            };
        }

        await stopEntry(target);
        entries.delete(pluginId);
        stateAdapter.remove(pluginId);

        if (opts.purgeStorage) {
            await purgePluginStorage(pluginId, storageBackend);
        }

        notify();
        return { ok: true };
    };

    const grantPermissions = (pluginId: string, permissions: readonly BanditPermission[]): BanditActionResult => {
        const entry = entries.get(pluginId);
        if (!entry) {
            return { ok: false, error: `Unknown Bandit plugin "${pluginId}".` };
        }

        const declaredIds = new Set(entry.definition.manifest.permissions.map(p => p.permission));
        const validToGrant = permissions.filter(p => declaredIds.has(p));

        const persisted = ensurePersistedState(entry);
        persisted.grantedPermissions = Array.from(new Set([...persisted.grantedPermissions, ...validToGrant]));
        stateAdapter.set(pluginId, persisted);
        notify();
        return { ok: true };
    };

    const revokePermission = async (pluginId: string, permission: BanditPermission): Promise<BanditActionResult> => {
        const entry = entries.get(pluginId);
        if (!entry) {
            return { ok: false, error: `Unknown Bandit plugin "${pluginId}".` };
        }

        const persisted = ensurePersistedState(entry);
        persisted.grantedPermissions = persisted.grantedPermissions.filter(p => p !== permission);

        // Revoking a declared permission stops the plugin so the change takes effect immediately
        const isDeclared = entry.definition.manifest.permissions.some(p => p.permission === permission);
        if (isDeclared && entry.started) {
            await stopEntry(entry);
            persisted.enabled = false;
        }

        stateAdapter.set(pluginId, persisted);
        notify();
        return { ok: true };
    };

    const setSetting = (pluginId: string, key: string, value: unknown): BanditActionResult => {
        const entry = entries.get(pluginId);
        if (!entry) {
            return { ok: false, error: `Unknown Bandit plugin "${pluginId}".` };
        }

        const persisted = ensurePersistedState(entry);
        const nextSettings = resolvePluginSettings(entry.definition.settings, {
            ...persisted.settings,
            [key]: value
        });

        persisted.settings = nextSettings;
        stateAdapter.set(pluginId, persisted);

        for (const listener of entry.settingListeners) {
            try {
                listener(key, nextSettings[key]);
            } catch (err) {
                logger.error(`Setting change listener failed for "${pluginId}.${key}"`, err);
            }
        }

        notify();
        return { ok: true };
    };

    const invokeSettingButton = async (pluginId: string, key: string): Promise<BanditActionResult> => {
        const entry = entries.get(pluginId);
        if (!entry) {
            return { ok: false, error: `Unknown Bandit plugin "${pluginId}".` };
        }

        const def = entry.definition.settings?.[key];
        if (!def || def.type !== "button") {
            return { ok: false, error: `Setting "${key}" is not a button action.` };
        }

        const ctx = entry.context ?? createContextForEntry(entry);
        try {
            await def.onClick(ctx);
            return { ok: true };
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            logger.error(`Setting button "${pluginId}.${key}" failed`, err);
            return { ok: false, error: message };
        }
    };

    const startEnabledPlugins = async (): Promise<void> => {
        const enabledIds = Array.from(entries.keys()).filter(id => ensurePersistedState(entries.get(id)!).enabled);
        const startedThisPass = new Set<string>();

        for (const id of enabledIds) {
            if (startedThisPass.has(id)) continue;

            const depRes = resolveDependencies(id);
            if (!depRes.ok) {
                const entry = entries.get(id)!;
                entry.lastError = depRes.error;
                continue;
            }

            for (const depId of depRes.order) {
                if (startedThisPass.has(depId)) continue;
                const depEntry = entries.get(depId)!;
                const persisted = ensurePersistedState(depEntry);
                if (!persisted.enabled && depId !== id) continue;

                persisted.pendingRestart = false;
                stateAdapter.set(depId, persisted);

                await startEntry(depEntry);
                startedThisPass.add(depId);
            }
        }

        notify();
    };

    const listPlugins = (): BanditPluginSnapshot[] => {
        return Array.from(entries.keys())
            .map(id => getSnapshot(id)!)
            .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));
    };

    const getPermissionAudit = (): BanditPermissionAuditItem[] => {
        return listPlugins().map(plugin => ({
            pluginId: plugin.id,
            pluginName: plugin.manifest.name,
            enabled: plugin.enabled,
            declared: [...plugin.manifest.permissions],
            granted: [...plugin.grantedPermissions]
        }));
    };

    const clearPluginStorage = async (pluginId: string): Promise<number> => {
        const deleted = await purgePluginStorage(pluginId, storageBackend);
        notify();
        return deleted;
    };

    const subscribe = (listener: () => void): (() => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
    };

    return {
        register,
        unregister,
        enable,
        disable,
        reload,
        resolveDependencies,
        grantPermissions,
        revokePermission,
        setSetting,
        invokeSettingButton,
        startEnabledPlugins,
        listPlugins,
        getPlugin: getSnapshot,
        getPermissionAudit,
        clearPluginStorage,
        subscribe,
        storageBackend
    };
}

export type BanditPluginManagerInstance = ReturnType<typeof createBanditPluginManager>;
