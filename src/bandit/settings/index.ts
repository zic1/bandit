/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { InfoIcon, PaintbrushIcon, PatchHelperIcon, PluginsIcon, SafetyIcon, UpdaterIcon } from "@components/Icons";
import type { IconProps } from "@utils/types";
import type { ComponentType } from "react";

import { BanditIcon, BellIcon, CleanSweepIcon, KeybindsIcon } from "./icons";
import AboutTab from "./tabs/AboutTab";
import AppearanceTab from "./tabs/AppearanceTab";
import CleanSweepTab from "./tabs/CleanSweepTab";
import DeveloperTab from "./tabs/DeveloperTab";
import KeybindsTab from "./tabs/KeybindsTab";
import NotificationsTab from "./tabs/NotificationsTab";
import OverviewTab from "./tabs/OverviewTab";
import PluginsTab from "./tabs/PluginsTab";
import PrivacyTab from "./tabs/PrivacyTab";
import UpdatesTab from "./tabs/UpdatesTab";

export interface BanditSettingsEntry {
    key: string;
    title: string;
    panelTitle?: string;
    Component: ComponentType<{}>;
    Icon: ComponentType<IconProps>;
}

/**
 * Returns the native Discord settings sidebar entries for the Bandit section.
 */
export function getBanditSettingsEntries(): BanditSettingsEntry[] {
    return [
        {
            key: "bandit_overview",
            title: "Overview",
            panelTitle: "Bandit",
            Component: OverviewTab,
            Icon: BanditIcon
        },
        {
            key: "bandit_plugins",
            title: "Plugins",
            panelTitle: "Bandit Plugins",
            Component: PluginsTab,
            Icon: PluginsIcon
        },
        {
            key: "bandit_cleansweep",
            title: "CleanSweep",
            panelTitle: "CleanSweep",
            Component: CleanSweepTab,
            Icon: CleanSweepIcon
        },
        {
            key: "bandit_privacy",
            title: "Privacy Centre",
            panelTitle: "Privacy Centre",
            Component: PrivacyTab,
            Icon: SafetyIcon
        },
        {
            key: "bandit_appearance",
            title: "Themes & Appearance",
            panelTitle: "Themes & Appearance",
            Component: AppearanceTab,
            Icon: PaintbrushIcon
        },
        {
            key: "bandit_notifications",
            title: "Notifications",
            panelTitle: "Bandit Notifications",
            Component: NotificationsTab,
            Icon: BellIcon
        },
        {
            key: "bandit_keybinds",
            title: "Keybinds",
            panelTitle: "Keybinds",
            Component: KeybindsTab,
            Icon: KeybindsIcon
        },
        {
            key: "bandit_developer",
            title: "Developer Settings",
            panelTitle: "Developer Settings",
            Component: DeveloperTab,
            Icon: PatchHelperIcon
        },
        {
            key: "bandit_updates",
            title: "Updates",
            panelTitle: "Bandit Updates",
            Component: UpdatesTab,
            Icon: UpdaterIcon
        },
        {
            key: "bandit_about",
            title: "About Bandit",
            panelTitle: "About Bandit",
            Component: AboutTab,
            Icon: InfoIcon
        }
    ];
}

export { BanditIcon, BellIcon, CleanSweepIcon, KeybindsIcon } from "./icons";
export {
    AboutTab,
    AppearanceTab,
    CleanSweepTab,
    DeveloperTab,
    KeybindsTab,
    NotificationsTab,
    OverviewTab,
    PluginsTab,
    PrivacyTab,
    UpdatesTab
};
