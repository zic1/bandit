/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import {
    BanditPermission,
    BanditPermissionDeclaration,
    BanditPermissionInput,
    isValidBanditPermission,
    normalizePermissionDeclarations
} from "@bandit/permissions/types";

export type BanditPluginCategory = "privacy" | "utility" | "appearance" | "developer" | "other";

export interface BanditPluginDependency {
    id: string;
    minVersion?: string;
}

export type BanditPluginDependencyInput = string | BanditPluginDependency;

export interface BanditPluginManifest {
    /** Unique lowercase identifier, e.g. "bandit.autodelete" or "example-plugin" */
    id: string;
    name: string;
    description: string;
    version: string;
    author: string;
    homepage?: string;
    repository?: string;
    minBanditVersion?: string;
    entry?: string;
    permissions: BanditPermissionDeclaration[];
    dependencies: BanditPluginDependency[];
    category: BanditPluginCategory;
    tags: string[];
    requiresRestart: boolean;
}

export interface BanditPluginManifestInput {
    id: string;
    name: string;
    description: string;
    version: string;
    author: string;
    homepage?: string;
    repository?: string;
    minBanditVersion?: string;
    entry?: string;
    permissions?: readonly BanditPermissionInput[];
    dependencies?: readonly BanditPluginDependencyInput[];
    category?: BanditPluginCategory;
    tags?: readonly string[];
    requiresRestart?: boolean;
}

export interface ParsedSemver {
    major: number;
    minor: number;
    patch: number;
    prerelease: string | null;
}

export interface ManifestValidationResult {
    ok: boolean;
    errors: string[];
}

const PLUGIN_ID_REGEX = /^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/;
const SEMVER_REGEX = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;
const VALID_CATEGORIES = new Set<BanditPluginCategory>(["privacy", "utility", "appearance", "developer", "other"]);

/**
 * Parses a strict semantic version string (e.g. "1.2.3" or "0.1.0-alpha.1").
 */
export function parseSemver(version: string): ParsedSemver | null {
    if (typeof version !== "string") return null;
    const match = SEMVER_REGEX.exec(version.trim());
    if (!match) return null;

    return {
        major: Number(match[1]),
        minor: Number(match[2]),
        patch: Number(match[3]),
        prerelease: match[4] ?? null
    };
}

/**
 * Compares two semantic version strings. Returns -1, 0, or 1.
 */
export function compareSemver(a: string, b: string): number {
    const pa = parseSemver(a);
    const pb = parseSemver(b);
    if (!pa || !pb) {
        throw new Error(`Invalid semantic version comparison: "${a}" vs "${b}"`);
    }

    if (pa.major !== pb.major) return pa.major < pb.major ? -1 : 1;
    if (pa.minor !== pb.minor) return pa.minor < pb.minor ? -1 : 1;
    if (pa.patch !== pb.patch) return pa.patch < pb.patch ? -1 : 1;

    if (pa.prerelease === pb.prerelease) return 0;
    if (pa.prerelease === null) return 1;
    if (pb.prerelease === null) return -1;

    const aParts = pa.prerelease.split(".");
    const bParts = pb.prerelease.split(".");
    const len = Math.max(aParts.length, bParts.length);

    for (let i = 0; i < len; i++) {
        const x = aParts[i];
        const y = bParts[i];
        if (x === undefined) return -1;
        if (y === undefined) return 1;
        if (x === y) continue;

        const xNum = /^\d+$/.test(x);
        const yNum = /^\d+$/.test(y);
        if (xNum && yNum) return Number(x) < Number(y) ? -1 : 1;
        if (xNum !== yNum) return xNum ? -1 : 1;
        return x < y ? -1 : 1;
    }

    return 0;
}

/**
 * Returns true if currentVersion is greater than or equal to minVersion.
 */
export function satisfiesMinVersion(currentVersion: string, minVersion: string): boolean {
    if (!parseSemver(currentVersion) || !parseSemver(minVersion)) return false;
    return compareSemver(currentVersion, minVersion) >= 0;
}

function isValidHttpUrl(value: string): boolean {
    try {
        const parsed = new URL(value);
        return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
        return false;
    }
}

/**
 * Normalizes raw dependency entries into structured dependency objects.
 */
export function normalizeDependencies(
    dependencies: readonly BanditPluginDependencyInput[] | undefined
): BanditPluginDependency[] {
    if (!dependencies?.length) return [];

    const map = new Map<string, BanditPluginDependency>();
    for (const dep of dependencies) {
        if (typeof dep === "string") {
            const id = dep.trim();
            if (id) map.set(id, { id });
        } else if (dep && typeof dep === "object" && typeof dep.id === "string") {
            const id = dep.id.trim();
            if (id) {
                map.set(id, {
                    id,
                    minVersion: dep.minVersion?.trim() || undefined
                });
            }
        }
    }

    return Array.from(map.values());
}

/**
 * Normalizes a partial manifest input into a canonical BanditPluginManifest object.
 */
export function normalizePluginManifest(input: BanditPluginManifestInput): BanditPluginManifest {
    return {
        id: typeof input.id === "string" ? input.id.trim() : "",
        name: typeof input.name === "string" ? input.name.trim() : "",
        description: typeof input.description === "string" ? input.description.trim() : "",
        version: typeof input.version === "string" ? input.version.trim() : "",
        author: typeof input.author === "string" ? input.author.trim() : "",
        homepage: input.homepage?.trim() || undefined,
        repository: input.repository?.trim() || undefined,
        minBanditVersion: input.minBanditVersion?.trim() || undefined,
        entry: input.entry?.trim() || undefined,
        permissions: normalizePermissionDeclarations(input.permissions),
        dependencies: normalizeDependencies(input.dependencies),
        category: input.category ?? "other",
        tags: input.tags ? Array.from(new Set(input.tags.map(t => t.trim()).filter(Boolean))) : [],
        requiresRestart: Boolean(input.requiresRestart)
    };
}

/**
 * Validates a raw Bandit plugin manifest input before registration or loading.
 */
export function validatePluginManifest(
    input: BanditPluginManifestInput,
    currentBanditVersion?: string
): ManifestValidationResult {
    const errors: string[] = [];

    if (!input || typeof input !== "object") {
        return { ok: false, errors: ["Manifest must be an object."] };
    }

    if (typeof input.id !== "string" || !PLUGIN_ID_REGEX.test(input.id.trim())) {
        errors.push("Invalid plugin id: must be 3-64 lowercase alphanumeric characters, dots, underscores, or hyphens.");
    }

    if (typeof input.name !== "string" || input.name.trim().length < 2) {
        errors.push("Plugin name must be at least 2 characters.");
    }

    if (typeof input.description !== "string" || input.description.trim().length < 4) {
        errors.push("Plugin description must be at least 4 characters.");
    }

    if (typeof input.version !== "string" || !parseSemver(input.version)) {
        errors.push("Plugin version must be valid semver (e.g. 1.0.0).");
    }

    if (typeof input.author !== "string" || input.author.trim().length < 1) {
        errors.push("Plugin author is required.");
    }

    if (input.homepage !== undefined && !isValidHttpUrl(input.homepage)) {
        errors.push("Homepage must be a valid http(s) URL.");
    }

    if (input.repository !== undefined && !isValidHttpUrl(input.repository)) {
        errors.push("Repository must be a valid http(s) URL.");
    }

    if (input.category !== undefined && !VALID_CATEGORIES.has(input.category)) {
        errors.push(`Unsupported plugin category "${String(input.category)}".`);
    }

    if (input.minBanditVersion !== undefined) {
        if (!parseSemver(input.minBanditVersion)) {
            errors.push("minBanditVersion must be valid semver.");
        } else if (currentBanditVersion && !satisfiesMinVersion(currentBanditVersion, input.minBanditVersion)) {
            errors.push(
                `Plugin requires Bandit ${input.minBanditVersion} or newer (current: ${currentBanditVersion}).`
            );
        }
    }

    if (input.permissions !== undefined) {
        if (!Array.isArray(input.permissions)) {
            errors.push("Permissions must be an array.");
        } else {
            for (const item of input.permissions) {
                const permId = typeof item === "string" ? item : item?.permission;
                if (typeof permId !== "string" || !isValidBanditPermission(permId)) {
                    errors.push(`Unknown permission "${String(permId)}".`);
                }
            }
        }
    }

    if (input.dependencies !== undefined) {
        if (!Array.isArray(input.dependencies)) {
            errors.push("Dependencies must be an array.");
        } else {
            const selfId = typeof input.id === "string" ? input.id.trim() : "";
            for (const dep of input.dependencies) {
                const depId = typeof dep === "string" ? dep.trim() : dep?.id?.trim();
                const depMin = typeof dep === "string" ? undefined : dep?.minVersion;

                if (!depId || !PLUGIN_ID_REGEX.test(depId)) {
                    errors.push(`Invalid dependency id "${String(depId)}".`);
                } else if (depId === selfId) {
                    errors.push("A plugin cannot depend on itself.");
                }

                if (depMin !== undefined && !parseSemver(depMin)) {
                    errors.push(`Invalid minVersion "${depMin}" for dependency "${depId}".`);
                }
            }
        }
    }

    return {
        ok: errors.length === 0,
        errors
    };
}

/**
 * Extracts raw permission IDs from a normalized manifest.
 */
export function getManifestPermissionIds(manifest: BanditPluginManifest): BanditPermission[] {
    return manifest.permissions.map(p => p.permission);
}
