/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { classes } from "@utils/misc";
import type { IconProps } from "@utils/types";

/**
 * Minimal geometric emblem representing Bandit.
 */
export function BanditIcon({ height = 20, width = 20, className }: IconProps) {
    return (
        <svg
            className={classes(className, "vc-icon")}
            role="img"
            aria-label="Bandit"
            width={width}
            height={height}
            viewBox="0 0 24 24"
            fill="none"
        >
            <path
                d="M4 5.5L12 2L20 5.5V12.2C20 16.9 16.6 20.6 12 22C7.4 20.6 4 16.9 4 12.2V5.5Z"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinejoin="round"
            />
            <path
                d="M8.5 11.2L12 9.5L15.5 11.2L14.3 14.5H9.7L8.5 11.2Z"
                fill="currentColor"
            />
        </svg>
    );
}

/**
 * Minimal bell icon for Bandit Notifications navigation.
 */
export function BellIcon({ height = 20, width = 20, className }: IconProps) {
    return (
        <svg
            className={classes(className, "vc-icon")}
            role="img"
            aria-label="Notifications"
            width={width}
            height={height}
            viewBox="0 0 24 24"
            fill="currentColor"
        >
            <path d="M12 2a7 7 0 0 0-7 7v4.29l-1.71 1.7a1 1 0 0 0 .71 1.71h16a1 1 0 0 0 .71-1.71L19 13.29V9a7 7 0 0 0-7-7Zm0 20a3 3 0 0 0 2.83-2H9.17A3 3 0 0 0 12 22Z" />
        </svg>
    );
}

/**
 * Minimal keyboard icon for Bandit Keybinds navigation.
 */
export function KeybindsIcon({ height = 20, width = 20, className }: IconProps) {
    return (
        <svg
            className={classes(className, "vc-icon")}
            role="img"
            aria-label="Keybinds"
            width={width}
            height={height}
            viewBox="0 0 24 24"
            fill="currentColor"
        >
            <path d="M4 5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2H4Zm2 4h2v2H6V9Zm3 0h2v2H9V9Zm3 0h2v2h-2V9Zm3 0h3v2h-3V9ZM6 13h2v2H6v-2Zm3 0h6v2H9v-2Zm7 0h2v2h-2v-2Z" />
        </svg>
    );
}

/**
 * Minimal broom/sweep icon for CleanSweep navigation.
 */
export function CleanSweepIcon({ height = 20, width = 20, className }: IconProps) {
    return (
        <svg
            className={classes(className, "vc-icon")}
            role="img"
            aria-label="CleanSweep"
            width={width}
            height={height}
            viewBox="0 0 24 24"
            fill="none"
        >
            <path
                d="M15.5 3.5L20.5 8.5M14 5L6.5 12.5C5.2 13.8 4.4 15.6 4.2 17.5L4 19.8L6.3 19.6C8.2 19.4 10 18.6 11.3 17.3L18.8 9.8L14 5Z"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
            />
            <path
                d="M9.5 10.5L13.5 14.5"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
            />
        </svg>
    );
}
