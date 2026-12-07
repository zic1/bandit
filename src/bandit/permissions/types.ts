/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export const BANDIT_PERMISSION_IDS = [
    "messages.read",
    "messages.send",
    "messages.delete.own",
    "channels.read",
    "storage.local",
    "notifications.create",
    "network.external",
    "settings.read",
    "settings.write"
] as const;

export type BanditPermission = (typeof BANDIT_PERMISSION_IDS)[number];

export type BanditPermissionRisk = "low" | "moderate" | "elevated";

export interface BanditPermissionDeclaration {
    permission: BanditPermission;
    reason: string;
}

export type BanditPermissionInput = BanditPermission | BanditPermissionDeclaration;

export interface BanditPermissionDescriptor {
    id: BanditPermission;
    label: string;
    description: string;
    risk: BanditPermissionRisk;
    /** Sensitive permissions require explicit user approval before a plugin can start */
    requiresApproval: boolean;
    /** Honest description of what Bandit enforces versus shared-renderer limits */
    enforcementNote: string;
}

export const BANDIT_SECURITY_BOUNDARY_NOTE =
    "Bandit plugins execute in the shared client renderer process. Permissions gate Bandit SDK APIs and disclose plugin intent, but they do not provide an OS-level security sandbox.";

export const BANDIT_PERMISSIONS: Record<BanditPermission, BanditPermissionDescriptor> = {
    "messages.read": {
        id: "messages.read",
        label: "Read Messages",
        description: "Observe incoming message events and inspect message metadata through the Bandit SDK.",
        risk: "moderate",
        requiresApproval: true,
        enforcementNote: "Enforced by Bandit's SDK event and message helpers; does not isolate direct renderer memory."
    },
    "messages.send": {
        id: "messages.send",
        label: "Send Messages",
        description: "Send messages on your behalf through Bandit SDK message helpers.",
        risk: "elevated",
        requiresApproval: true,
        enforcementNote: "Enforced by Bandit's SDK message API; requires explicit approval before activation."
    },
    "messages.delete.own": {
        id: "messages.delete.own",
        label: "Delete Own Messages",
        description: "Request deletion of messages authored by your own account via Discord's API.",
        risk: "elevated",
        requiresApproval: true,
        enforcementNote: "Bandit SDK verifies author ownership and enforces rate-limit backoff; cannot remove screenshots, notifications, or external copies."
    },
    "channels.read": {
        id: "channels.read",
        label: "Read Channels & Servers",
        description: "Inspect channel and server identifiers, names, and types.",
        risk: "moderate",
        requiresApproval: true,
        enforcementNote: "Enforced by Bandit's SDK channel lookup helpers."
    },
    "storage.local": {
        id: "storage.local",
        label: "Local Plugin Storage",
        description: "Read and write keys inside this plugin's isolated namespace in Bandit local storage.",
        risk: "low",
        requiresApproval: false,
        enforcementNote: "Enforced by Bandit's namespaced storage API; does not block raw browser storage access in the shared renderer."
    },
    "notifications.create": {
        id: "notifications.create",
        label: "Create Notifications",
        description: "Display in-client Bandit notifications.",
        risk: "low",
        requiresApproval: false,
        enforcementNote: "Enforced by Bandit's SDK notification facade."
    },
    "network.external": {
        id: "network.external",
        label: "External Network Requests",
        description: "Declare intent to communicate with external hosts subject to CSP policy.",
        risk: "elevated",
        requiresApproval: true,
        enforcementNote: "Advisory declaration and SDK check; Bandit does not provide an OS-level network sandbox."
    },
    "settings.read": {
        id: "settings.read",
        label: "Read Plugin Settings",
        description: "Read this plugin's configured settings values.",
        risk: "low",
        requiresApproval: false,
        enforcementNote: "Enforced by Bandit's SDK settings facade."
    },
    "settings.write": {
        id: "settings.write",
        label: "Modify Plugin Settings",
        description: "Programmatically update this plugin's persisted settings.",
        risk: "moderate",
        requiresApproval: true,
        enforcementNote: "Enforced by Bandit's SDK settings facade."
    }
};

/**
 * Checks whether an arbitrary string is a known Bandit permission identifier.
 */
export function isValidBanditPermission(value: string): value is BanditPermission {
    return Object.hasOwn(BANDIT_PERMISSIONS, value);
}

/**
 * Returns metadata describing a Bandit permission.
 */
export function getBanditPermissionDescriptor(permission: BanditPermission): BanditPermissionDescriptor {
    return BANDIT_PERMISSIONS[permission];
}

/**
 * Normalizes shorthand or detailed permission declarations into a deduplicated list.
 */
export function normalizePermissionDeclarations(
    inputs: readonly BanditPermissionInput[] | undefined
): BanditPermissionDeclaration[] {
    if (!inputs?.length) return [];

    const map = new Map<BanditPermission, BanditPermissionDeclaration>();
    for (const item of inputs) {
        if (typeof item === "string") {
            if (!isValidBanditPermission(item)) continue;
            if (!map.has(item)) {
                map.set(item, {
                    permission: item,
                    reason: BANDIT_PERMISSIONS[item].description
                });
            }
        } else if (item && typeof item === "object" && isValidBanditPermission(item.permission)) {
            map.set(item.permission, {
                permission: item.permission,
                reason: item.reason?.trim() || BANDIT_PERMISSIONS[item.permission].description
            });
        }
    }

    return Array.from(map.values());
}

/**
 * Checks whether a permission is present in a plugin's granted permission list.
 */
export function hasGrantedPermission(granted: readonly string[], permission: BanditPermission): boolean {
    return granted.includes(permission);
}

/**
 * Returns non-sensitive permissions that are automatically granted on plugin enable.
 */
export function getAutoGrantedPermissions(declarations: readonly BanditPermissionDeclaration[]): BanditPermission[] {
    return declarations
        .filter(d => !BANDIT_PERMISSIONS[d.permission].requiresApproval)
        .map(d => d.permission);
}

/**
 * Returns sensitive declared permissions that still require explicit user approval.
 */
export function getMissingSensitivePermissions(
    declarations: readonly BanditPermissionDeclaration[],
    granted: readonly BanditPermission[]
): BanditPermissionDeclaration[] {
    return declarations.filter(
        d => BANDIT_PERMISSIONS[d.permission].requiresApproval && !granted.includes(d.permission)
    );
}

/**
 * Verifies that a plugin holds a permission, throwing a descriptive error if not.
 */
export function assertBanditPermission(
    pluginId: string,
    permission: BanditPermission,
    granted: readonly BanditPermission[]
): void {
    if (!granted.includes(permission)) {
        throw new Error(`Bandit plugin "${pluginId}" lacks required permission "${permission}"`);
    }
}
