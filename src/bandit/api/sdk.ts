/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import {
    BanditPluginManifest,
    BanditPluginManifestInput,
    normalizePluginManifest
} from "@bandit/api/manifest";
import { BanditPluginSettingsSchema } from "@bandit/api/settings";
import { BanditLogger, createBanditLogger } from "@bandit/core/logger";
import {
    assertBanditPermission,
    BanditPermission
} from "@bandit/permissions/types";
import { BanditPluginStorage, BanditStorageBackend, createPluginStorage } from "@bandit/storage/pluginStorage";

export type {
    BanditPluginCategory,
    BanditPluginDependency,
    BanditPluginDependencyInput,
    BanditPluginManifest,
    BanditPluginManifestInput,
    ManifestValidationResult
} from "@bandit/api/manifest";
export {
    compareSemver,
    normalizePluginManifest,
    parseSemver,
    satisfiesMinVersion,
    validatePluginManifest
} from "@bandit/api/manifest";
export type {
    BanditBooleanSetting,
    BanditButtonSetting,
    BanditInfoSetting,
    BanditNumberSetting,
    BanditPluginSettingsSchema,
    BanditSelectOption,
    BanditSelectSetting,
    BanditSettingDefinition,
    BanditSliderSetting,
    BanditStringSetting
} from "@bandit/api/settings";
export type { BanditLogger } from "@bandit/core/logger";
export type {
    BanditPermission,
    BanditPermissionDeclaration,
    BanditPermissionDescriptor,
    BanditPermissionInput,
    BanditPermissionRisk
} from "@bandit/permissions/types";
export {
    BANDIT_PERMISSION_IDS,
    BANDIT_PERMISSIONS,
    BANDIT_SECURITY_BOUNDARY_NOTE
} from "@bandit/permissions/types";
export type { BanditPluginStorage } from "@bandit/storage/pluginStorage";

export interface BanditNotificationOptions {
    title: string;
    body: string;
    color?: string;
}

export interface BanditGuildInfo {
    id: string;
    name: string;
}

export interface BanditChannelInfo {
    id: string;
    name: string;
    guildId: string | null;
    guildName?: string;
    isDm: boolean;
    accessible: boolean;
    inaccessibleReason?: string;
}

export interface BanditAttachmentRef {
    id: string;
    filename: string;
    url: string;
    contentType?: string;
    size?: number;
}

export interface BanditHistoryMessage {
    id: string;
    channelId: string;
    guildId: string | null;
    authorId: string;
    authorUsername?: string;
    content: string;
    timestamp: number;
    type: number;
    pinned: boolean;
    attachments: BanditAttachmentRef[];
}

export interface BanditFetchHistoryResult {
    ok: boolean;
    messages: BanditHistoryMessage[];
    status?: number;
    retryAfterMs?: number;
    error?: string;
}

export interface BanditDeleteMessageResult {
    ok: boolean;
    status?: number;
    retryAfterMs?: number;
    error?: string;
}

export interface BanditMessageCreateEvent {
    id: string;
    channelId: string;
    guildId: string | null;
    authorId: string;
    content: string;
    pinned: boolean;
    hasAttachments: boolean;
    timestamp: number;
}

export type BanditPluginEventMap = {
    "message:create": BanditMessageCreateEvent;
    "message:delete": { id: string; channelId: string; };
};

export type BanditPluginEventName = keyof BanditPluginEventMap;

export interface BanditPluginRuntimeAdapter {
    showNotification(options: BanditNotificationOptions): void;
    subscribeEvent<E extends BanditPluginEventName>(
        eventName: E,
        handler: (payload: BanditPluginEventMap[E]) => void
    ): () => void;
    getCurrentUserId(): string | null;
    getChannel(channelId: string): BanditChannelInfo | null;
    listGuilds(): BanditGuildInfo[];
    listGuildChannels(guildId: string): BanditChannelInfo[];
    listDmChannels(): BanditChannelInfo[];
    fetchHistoryPage(
        channelId: string,
        options?: { before?: string; limit?: number; }
    ): Promise<BanditFetchHistoryResult>;
    deleteOwnMessage(channelId: string, messageId: string, authorId: string): Promise<BanditDeleteMessageResult>;
}

export interface BanditPluginContext {
    readonly pluginId: string;
    readonly manifest: BanditPluginManifest;
    readonly logger: BanditLogger;
    hasPermission(permission: BanditPermission): boolean;
    getGrantedPermissions(): readonly BanditPermission[];
    onCleanup(cleanup: () => void | Promise<void>): void;
    storage: BanditPluginStorage;
    settings: {
        getAll(): Record<string, unknown>;
        get<T = unknown>(key: string): T | undefined;
        set(key: string, value: unknown): void;
        onChange(listener: (key: string, value: unknown) => void): () => void;
    };
    notifications: {
        show(options: BanditNotificationOptions): void;
    };
    events: {
        subscribe<E extends BanditPluginEventName>(
            eventName: E,
            handler: (payload: BanditPluginEventMap[E]) => void
        ): () => void;
    };
    channels: {
        get(channelId: string): BanditChannelInfo | null;
        listGuilds(): BanditGuildInfo[];
        listGuildChannels(guildId: string): BanditChannelInfo[];
        listDmChannels(): BanditChannelInfo[];
    };
    messages: {
        getCurrentUserId(): string | null;
        fetchHistoryPage(
            channelId: string,
            options?: { before?: string; limit?: number; }
        ): Promise<BanditFetchHistoryResult>;
        deleteOwn(channelId: string, messageId: string, authorId: string): Promise<BanditDeleteMessageResult>;
    };
}

export interface BanditPluginDefinition {
    manifest: BanditPluginManifest;
    /** Raw unvalidated input retained so the lifecycle manager can validate it cleanly */
    rawManifest: BanditPluginManifestInput;
    icon?: string;
    /** Optional dedicated native Discord settings panel key (e.g. "bandit_cleansweep_panel") */
    settingsPagePanelKey?: string;
    settings?: BanditPluginSettingsSchema;
    start?(context: BanditPluginContext): void | Promise<void>;
    stop?(context: BanditPluginContext): void | Promise<void>;
}

export interface DefineBanditPluginInput extends BanditPluginManifestInput {
    icon?: string;
    settingsPagePanelKey?: string;
    settings?: BanditPluginSettingsSchema;
    start?(context: BanditPluginContext): void | Promise<void>;
    stop?(context: BanditPluginContext): void | Promise<void>;
}

/**
 * Defines a native Bandit plugin with manifest metadata, optional settings, and lifecycle hooks.
 */
export function defineBanditPlugin(input: DefineBanditPluginInput): BanditPluginDefinition {
    const rawManifest: BanditPluginManifestInput = {
        id: input.id,
        name: input.name,
        description: input.description,
        version: input.version,
        author: input.author,
        homepage: input.homepage,
        repository: input.repository,
        minBanditVersion: input.minBanditVersion,
        entry: input.entry,
        permissions: input.permissions,
        dependencies: input.dependencies,
        category: input.category,
        tags: input.tags,
        requiresRestart: input.requiresRestart
    };

    return {
        manifest: normalizePluginManifest(rawManifest),
        rawManifest,
        icon: input.icon,
        settingsPagePanelKey: input.settingsPagePanelKey,
        settings: input.settings,
        start: input.start,
        stop: input.stop
    };
}

export interface CreateContextOptions {
    definition: BanditPluginDefinition;
    storageBackend: BanditStorageBackend;
    runtimeAdapter: BanditPluginRuntimeAdapter;
    getGrantedPermissions: () => readonly BanditPermission[];
    getSettings: () => Record<string, unknown>;
    setSetting: (key: string, value: unknown) => void;
    subscribeSettingChanges: (listener: (key: string, value: unknown) => void) => () => void;
    registerCleanup: (fn: () => void | Promise<void>) => void;
}

/**
 * Creates a capability-checked runtime context for a native Bandit plugin.
 */
export function createBanditPluginContext(options: CreateContextOptions): BanditPluginContext {
    const {
        definition,
        storageBackend,
        runtimeAdapter,
        getGrantedPermissions,
        getSettings,
        setSetting,
        subscribeSettingChanges,
        registerCleanup
    } = options;
    const { manifest } = definition;
    const pluginId = manifest.id;
    const logger = createBanditLogger(`Plugin:${pluginId}`);

    const requirePermission = (permission: BanditPermission) => {
        assertBanditPermission(pluginId, permission, getGrantedPermissions());
    };

    const storage = createPluginStorage(pluginId, storageBackend, () => requirePermission("storage.local"));

    return {
        pluginId,
        manifest,
        logger,
        hasPermission: permission => getGrantedPermissions().includes(permission),
        getGrantedPermissions: () => [...getGrantedPermissions()],
        onCleanup: fn => registerCleanup(fn),
        storage,
        settings: {
            getAll() {
                requirePermission("settings.read");
                return { ...getSettings() };
            },
            get<T = unknown>(key: string) {
                requirePermission("settings.read");
                return getSettings()[key] as T | undefined;
            },
            set(key: string, value: unknown) {
                requirePermission("settings.write");
                setSetting(key, value);
            },
            onChange(listener) {
                requirePermission("settings.read");
                const unsub = subscribeSettingChanges(listener);
                registerCleanup(unsub);
                return unsub;
            }
        },
        notifications: {
            show(notification) {
                requirePermission("notifications.create");
                runtimeAdapter.showNotification(notification);
            }
        },
        events: {
            subscribe(eventName, handler) {
                requirePermission("messages.read");
                const unsub = runtimeAdapter.subscribeEvent(eventName, payload => {
                    try {
                        handler(payload);
                    } catch (err) {
                        logger.error(`Unhandled error in ${eventName} handler`, err);
                    }
                });
                registerCleanup(unsub);
                return unsub;
            }
        },
        channels: {
            get(channelId) {
                requirePermission("channels.read");
                return runtimeAdapter.getChannel(channelId);
            },
            listGuilds() {
                requirePermission("channels.read");
                return runtimeAdapter.listGuilds();
            },
            listGuildChannels(guildId) {
                requirePermission("channels.read");
                return runtimeAdapter.listGuildChannels(guildId);
            },
            listDmChannels() {
                requirePermission("channels.read");
                return runtimeAdapter.listDmChannels();
            }
        },
        messages: {
            getCurrentUserId() {
                requirePermission("messages.read");
                return runtimeAdapter.getCurrentUserId();
            },
            fetchHistoryPage(channelId, opts) {
                requirePermission("messages.read");
                return runtimeAdapter.fetchHistoryPage(channelId, opts);
            },
            deleteOwn(channelId, messageId, authorId) {
                requirePermission("messages.delete.own");
                return runtimeAdapter.deleteOwnMessage(channelId, messageId, authorId);
            }
        }
    };
}

/**
 * Helper to create a no-op runtime adapter for unit tests or headless environments.
 */
export function createNoopRuntimeAdapter(): BanditPluginRuntimeAdapter {
    return {
        showNotification: () => { },
        subscribeEvent: () => () => { },
        getCurrentUserId: () => null,
        getChannel: () => null,
        listGuilds: () => [],
        listGuildChannels: () => [],
        listDmChannels: () => [],
        fetchHistoryPage: async () => ({ ok: false, messages: [], error: "Discord runtime adapter is unavailable." }),
        deleteOwnMessage: async () => ({ ok: false, error: "Discord runtime adapter is unavailable." })
    };
}
