/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BanditPluginManagerInstance } from "@bandit/api/lifecycle";
import autoDeletePlugin from "@bandit/plugins/autoDelete";
import cleanSweepPlugin from "@bandit/plugins/cleanSweep";
import starterPlugin from "@bandit/plugins/starter";

export const BUILTIN_BANDIT_PLUGINS = [
    cleanSweepPlugin,
    autoDeletePlugin,
    starterPlugin
] as const;

/**
 * Registers Bandit's built-in first-party and reference native plugins.
 */
export function registerBuiltinBanditPlugins(manager: BanditPluginManagerInstance): void {
    for (const plugin of BUILTIN_BANDIT_PLUGINS) {
        manager.register(plugin, {
            source: "builtin",
            removable: false
        });
    }
}
