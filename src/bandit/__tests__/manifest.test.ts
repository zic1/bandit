/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    compareSemver,
    normalizePluginManifest,
    parseSemver,
    satisfiesMinVersion,
    validatePluginManifest
} from "@bandit/api/manifest";
import {
    BanditMarketplacePackage,
    checkMarketplaceCompatibility,
    verifyPackageIntegrity
} from "@bandit/api/marketplace";

describe("Bandit manifest & semver validation", () => {
    it("parses and compares semantic versions accurately", () => {
        assert.deepEqual(parseSemver("1.2.3"), { major: 1, minor: 2, patch: 3, prerelease: null });
        assert.deepEqual(parseSemver("0.2.0-alpha.1"), { major: 0, minor: 2, patch: 0, prerelease: "alpha.1" });
        assert.equal(parseSemver("not-a-version"), null);

        assert.equal(compareSemver("1.0.0", "1.0.0"), 0);
        assert.equal(compareSemver("0.2.0-alpha.1", "0.2.0"), -1);
        assert.equal(compareSemver("0.2.0-alpha.2", "0.2.0-alpha.1"), 1);
        assert.equal(compareSemver("1.10.0", "1.2.0"), 1);
        assert.equal(satisfiesMinVersion("0.2.0-alpha.1", "0.2.0-alpha.1"), true);
        assert.equal(satisfiesMinVersion("0.1.9", "0.2.0-alpha.1"), false);
    });

    it("accepts a valid Bandit plugin manifest", () => {
        const res = validatePluginManifest({
            id: "bandit.example",
            name: "Example",
            description: "Valid native plugin manifest",
            version: "1.0.0",
            author: "Bandit Team",
            minBanditVersion: "0.2.0-alpha.1",
            repository: "https://github.com/zic1/bandit",
            permissions: [
                "storage.local",
                { permission: "messages.read", reason: "Observe own messages" }
            ]
        }, "0.2.0-alpha.1");

        assert.equal(res.ok, true);
        assert.deepEqual(res.errors, []);
    });

    it("rejects malformed IDs, bad semver, unknown permissions, self-dependencies, and version mismatches", () => {
        const res = validatePluginManifest({
            id: "Invalid ID!",
            name: "A",
            description: "bad",
            version: "1.0",
            author: "",
            homepage: "javascript:alert(1)",
            minBanditVersion: "2.0.0",
            permissions: ["not.a.permission" as any],
            dependencies: ["Invalid ID!"]
        }, "0.2.0-alpha.1");

        assert.equal(res.ok, false);
        assert.ok(res.errors.some(e => e.includes("Invalid plugin id")));
        assert.ok(res.errors.some(e => e.includes("semver")));
        assert.ok(res.errors.some(e => e.includes("Unknown permission")));
        assert.ok(res.errors.some(e => e.includes("requires Bandit 2.0.0")));
        assert.ok(res.errors.some(e => e.includes("Homepage")));
    });

    it("verifies marketplace package compatibility and SHA-256 integrity", async () => {
        const bytes = new TextEncoder().encode("bandit-package-payload");
        const digestBuf = await crypto.subtle.digest("SHA-256", bytes);
        const sha256 = Array.from(new Uint8Array(digestBuf), b => b.toString(16).padStart(2, "0")).join("");

        const pkg: BanditMarketplacePackage = {
            manifest: normalizePluginManifest({
                id: "community.sample",
                name: "Sample Package",
                description: "Signed marketplace test package",
                version: "1.0.0",
                author: "Community",
                minBanditVersion: "0.2.0-alpha.1"
            }),
            publisher: { id: "community", displayName: "Community", verified: false },
            publishedAt: "2026-12-07T00:00:00.000Z",
            downloadUrl: "https://example.com/sample.bandit",
            integrity: { algorithm: "sha256", value: sha256 }
        };

        assert.equal(checkMarketplaceCompatibility(pkg, "0.2.0-alpha.1").compatible, true);
        assert.equal(checkMarketplaceCompatibility(pkg, "0.1.0").compatible, false);
        assert.equal(await verifyPackageIntegrity(bytes, pkg.integrity), true);
        assert.equal(
            await verifyPackageIntegrity(new TextEncoder().encode("tampered"), pkg.integrity),
            false
        );
    });
});
