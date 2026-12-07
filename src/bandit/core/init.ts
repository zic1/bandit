/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { BanditPluginManager } from "@bandit/api/runtime";
import { BANDIT_VERSION, getBanditBuildInfo } from "@bandit/core/brand";
import { createBanditLogger } from "@bandit/core/logger";
import { registerBuiltinBanditPlugins } from "@bandit/plugins";
import { hydrateBanditConfig } from "@bandit/storage/store";
import { onlyOnce } from "@utils/onlyOnce";

const logger = createBanditLogger("Core");

/**
 * Initializes Bandit's core services and registers built-in native Bandit plugins.
 */
export const initBandit = onlyOnce(function initBandit() {
    const info = getBanditBuildInfo();
    logger.info(`Initializing Bandit ${BANDIT_VERSION} (${info.gitHash}, ${info.platform})`);

    registerBuiltinBanditPlugins(BanditPluginManager);
    void hydrateBanditConfig();
});

/**
 * Hydrates persisted Bandit state and starts all enabled native Bandit plugins once Discord is ready.
 */
export const startBanditRuntime = onlyOnce(async function startBanditRuntime() {
    await hydrateBanditConfig();
    await BanditPluginManager.startEnabledPlugins();
});
