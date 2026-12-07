/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import {
    BANDIT_NAME,
    BANDIT_PALETTE,
    BANDIT_REPO,
    BANDIT_SLOGAN,
    BANDIT_UPSTREAM_REPO,
    BANDIT_VERSION
} from "@bandit/core/constants";

import gitHash from "~git-hash";
import gitRemote from "~git-remote";

export {
    BANDIT_NAME,
    BANDIT_PALETTE,
    BANDIT_REPO,
    BANDIT_SLOGAN,
    BANDIT_UPSTREAM_REPO,
    BANDIT_VERSION
};

export interface BanditBuildInfo {
    name: string;
    slogan: string;
    version: string;
    upstreamVersion: string;
    gitHash: string;
    gitRemote: string;
    buildTimestamp: number;
    platform: "web" | "vesktop" | "desktop";
    isDev: boolean;
    isStandalone: boolean;
}

/**
 * Returns runtime identity and build metadata for Bandit.
 */
export function getBanditBuildInfo(): BanditBuildInfo {
    const platform = IS_WEB
        ? "web"
        : IS_VESKTOP
            ? "vesktop"
            : "desktop";

    return {
        name: BANDIT_NAME,
        slogan: BANDIT_SLOGAN,
        version: BANDIT_VERSION,
        upstreamVersion: VERSION,
        gitHash,
        gitRemote: gitRemote || BANDIT_REPO,
        buildTimestamp: BUILD_TIMESTAMP,
        platform,
        isDev: IS_DEV,
        isStandalone: IS_STANDALONE
    };
}

/**
 * Returns the Bandit user-agent string for Bandit-owned services.
 */
export function getBanditUserAgent(): string {
    const remote = gitRemote || BANDIT_REPO;
    return `${BANDIT_NAME}/${BANDIT_VERSION} (${gitHash}; https://github.com/${remote})`;
}
