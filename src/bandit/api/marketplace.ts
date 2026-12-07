/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { BanditPluginManifest, satisfiesMinVersion, validatePluginManifest } from "@bandit/api/manifest";

export interface BanditMarketplacePublisher {
    id: string;
    displayName: string;
    verified: boolean;
    homepage?: string;
}

export interface BanditIntegrityDigest {
    algorithm: "sha256";
    value: string;
}

export interface BanditMarketplaceRepositoryMeta {
    id: string;
    name: string;
    url: string;
    official: boolean;
    enabled: boolean;
}

export interface BanditMarketplacePackage {
    manifest: BanditPluginManifest;
    publisher: BanditMarketplacePublisher;
    publishedAt: string;
    downloadUrl: string;
    integrity: BanditIntegrityDigest;
    releaseNotes?: string;
}

export interface BanditMarketplaceCompatibility {
    compatible: boolean;
    reasons: string[];
}

export const BANDIT_OFFICIAL_REPOSITORY: BanditMarketplaceRepositoryMeta = {
    id: "bandit-official",
    name: "Bandit Official Plugin Directory",
    url: "https://github.com/zic1/bandit",
    official: true,
    enabled: false
};

/**
 * Evaluates whether a marketplace plugin package is compatible with a given Bandit version.
 */
export function checkMarketplaceCompatibility(
    pkg: BanditMarketplacePackage,
    currentBanditVersion: string
): BanditMarketplaceCompatibility {
    const validation = validatePluginManifest(pkg.manifest, currentBanditVersion);
    const reasons = [...validation.errors];

    if (pkg.manifest.minBanditVersion && !satisfiesMinVersion(currentBanditVersion, pkg.manifest.minBanditVersion)) {
        if (!reasons.some(r => r.includes("requires Bandit"))) {
            reasons.push(`Requires Bandit ${pkg.manifest.minBanditVersion} or newer.`);
        }
    }

    if (pkg.integrity.algorithm !== "sha256" || !/^[a-f0-9]{64}$/i.test(pkg.integrity.value)) {
        reasons.push("Package integrity digest must be a valid 64-character SHA-256 hex digest.");
    }

    return {
        compatible: reasons.length === 0,
        reasons
    };
}

/**
 * Computes and verifies a SHA-256 hex digest for package bytes using Web Crypto.
 */
export async function verifyPackageIntegrity(
    bytes: Uint8Array,
    expected: BanditIntegrityDigest
): Promise<boolean> {
    if (expected.algorithm !== "sha256") return false;
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const digest = await crypto.subtle.digest("SHA-256", buffer);
    const actualHex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
    return actualHex.toLowerCase() === expected.value.toLowerCase();
}
