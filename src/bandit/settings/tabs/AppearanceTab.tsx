/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useSettings } from "@api/Settings";
import { Divider } from "@components/Divider";
import { FormSwitch } from "@components/FormSwitch";
import { Heading } from "@components/Heading";
import { FolderIcon, PaintbrushIcon } from "@components/Icons";
import { Paragraph } from "@components/Paragraph";
import { QuickAction, QuickActionCard } from "@components/settings/QuickAction";
import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import { Margins } from "@utils/margins";
import { promptToRestart } from "@utils/promptToRestart";
import { SettingsRouter } from "@webpack/common";

const APPEARANCE_PATHS: Array<"useQuickCss" | "nativeTitleBar" | "transparent" | "disableMinSize"> = [
    "useQuickCss",
    "nativeTitleBar",
    "transparent",
    "disableMinSize"
];

function AppearanceTab() {
    const settings = useSettings(APPEARANCE_PATHS);

    return (
        <SettingsTab>
            <section className="bandit-section">
                <Heading tag="h3" className={Margins.bottom8}>Custom CSS &amp; Themes</Heading>
                <Paragraph className="bandit-section-desc">
                    Manage QuickCSS and local or online stylesheets. Bandit preserves Discord&apos;s native interface and applies your custom styles on top.
                </Paragraph>

                <QuickActionCard>
                    <QuickAction
                        Icon={PaintbrushIcon}
                        text="Edit QuickCSS"
                        action={() => VencordNative.quickCss.openEditor()}
                    />
                    <QuickAction
                        Icon={PaintbrushIcon}
                        text="Manage Themes"
                        action={() => SettingsRouter.openUserSettings("vencord_themes_panel")}
                    />
                    {!IS_WEB && (
                        <QuickAction
                            Icon={FolderIcon}
                            text="Open Themes Folder"
                            action={() => VencordNative.themes.openFolder()}
                        />
                    )}
                </QuickActionCard>
            </section>

            <Divider className="bandit-divider" />

            <section className="bandit-section">
                <Heading tag="h3" className={Margins.bottom8}>Window &amp; Stylesheet Options</Heading>
                <div className="bandit-switch-list">
                    <FormSwitch
                        className="bandit-form-switch"
                        title="Enable Custom CSS"
                        description="Apply your configured QuickCSS stylesheet on startup."
                        value={settings.useQuickCss}
                        hideBorder
                        onChange={value => {
                            settings.useQuickCss = value;
                        }}
                    />

                    {IS_DISCORD_DESKTOP && (
                        <FormSwitch
                            className="bandit-form-switch"
                            title="Use System Title Bar"
                            description="Show the operating system title bar alongside Discord's custom bar. Requires restart."
                            value={settings.nativeTitleBar}
                            hideBorder
                            onChange={value => {
                                settings.nativeTitleBar = value;
                                promptToRestart("relaunch");
                            }}
                        />
                    )}

                    {!IS_WEB && (
                        <FormSwitch
                            className="bandit-form-switch"
                            title="Enable Window Transparency"
                            description="Requires a theme supporting transparency. Disables window resizing on some platforms."
                            value={settings.transparent}
                            hideBorder
                            onChange={value => {
                                settings.transparent = value;
                                promptToRestart("relaunch");
                            }}
                        />
                    )}

                    {IS_DISCORD_DESKTOP && (
                        <FormSwitch
                            className="bandit-form-switch"
                            title="Disable Minimum Window Size"
                            description="Allow resizing the client below Discord's default minimum dimensions. Requires restart."
                            value={settings.disableMinSize}
                            hideBorder
                            onChange={value => {
                                settings.disableMinSize = value;
                                promptToRestart("relaunch");
                            }}
                        />
                    )}
                </div>
            </section>
        </SettingsTab>
    );
}

export default wrapTab(AppearanceTab, "Themes & Appearance");
