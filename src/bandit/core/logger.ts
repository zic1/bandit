/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { BANDIT_PALETTE } from "@bandit/core/constants";

export interface BanditLogger {
    log(...args: unknown[]): void;
    info(...args: unknown[]): void;
    warn(...args: unknown[]): void;
    error(...args: unknown[]): void;
    debug(...args: unknown[]): void;
}

type LogLevel = "log" | "info" | "warn" | "error" | "debug";

const LEVEL_COLORS: Record<LogLevel, string> = {
    log: BANDIT_PALETTE.accentGold,
    info: BANDIT_PALETTE.accentGold,
    warn: "#D4A359",
    error: "#D16D6D",
    debug: "#8F8A80"
};

/**
 * Creates a Bandit-prefixed console logger for a specific subsystem scope.
 */
export function createBanditLogger(scope: string, scopeColor = "#25262B"): BanditLogger {
    const write = (level: LogLevel, args: unknown[]) => {
        const isPlainEnv =
            typeof window === "undefined" ||
            (typeof IS_REPORTER !== "undefined" && IS_REPORTER && IS_WEB && !IS_VESKTOP);

        if (isPlainEnv) {
            console[level]("[Bandit]", `${scope}:`, ...args);
            return;
        }

        console[level](
            `%c Bandit %c %c ${scope} `,
            `background: ${LEVEL_COLORS[level]}; color: #0A0A0B; font-weight: 700; border-radius: 3px;`,
            "",
            `background: ${scopeColor}; color: ${BANDIT_PALETTE.textIvory}; font-weight: 600; border-radius: 3px;`,
            ...args
        );
    };

    return {
        log: (...args) => write("log", args),
        info: (...args) => write("info", args),
        warn: (...args) => write("warn", args),
        error: (...args) => write("error", args),
        debug: (...args) => write("debug", args)
    };
}
