/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { openNotificationLogModal } from "@api/Notifications/notificationLog";
import { useSettings } from "@api/Settings";
import { useBanditPlugins } from "@bandit/api/runtime";
import { getBanditBuildInfo } from "@bandit/core/brand";
import { BanditHeroBanner } from "@bandit/settings/components/BanditHeroBanner";
import { useBanditConfig } from "@bandit/storage/store";
import { Button } from "@components/Button";
import { Divider } from "@components/Divider";
import { FormSwitch } from "@components/FormSwitch";
import { Heading } from "@components/Heading";
import { FolderIcon, LogIcon, PaintbrushIcon, PluginsIcon, RestartIcon, SafetyIcon } from "@components/Icons";
import { Paragraph } from "@components/Paragraph";
import { QuickAction, QuickActionCard } from "@components/settings/QuickAction";
import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import NoTrack from "@plugins/_core/noTrack";
import { Margins } from "@utils/margins";
import { relaunch } from "@utils/native";
import { promptToRestart } from "@utils/promptToRestart";
import { SettingsRouter } from "@webpack/common";

const OVERVIEW_SETTINGS_PATHS: Array<"useQuickCss"> = ["useQuickCss"];
const DIAGNOSTICS_PATHS = ["privacy.localDiagnosticsEnabled"];

function OverviewTab() {
    const info = getBanditBuildInfo();
    const settings = useSettings(OVERVIEW_SETTINGS_PATHS);
    const { disableAnalytics } = NoTrack.settings.use(["disableAnalytics"]);
    const banditConfig = useBanditConfig(DIAGNOSTICS_PATHS);
    const plugins = useBanditPlugins();

    const activeCount = plugins.filter(p => p.started).length;

    return (
        <SettingsTab>
            <BanditHeroBanner
                size="compact"
                badge={info.isDev ? `v${info.version} · Dev` : `v${info.version}`}
                description="An independent, privacy-focused Discord client with its own native plugin ecosystem and local-first storage."
                meta={[
                    { label: "Build", value: info.gitHash },
                    { label: "Plugins", value: `${activeCount} / ${plugins.length} active` },
                    { label: "Discord Analytics", value: disableAnalytics ? "Blocked" : "Allowed" },
                    { label: "Bandit Telemetry", value: "None" }
                ]}
            />

            <section className="bandit-section">
                <Heading tag="h3" className={Margins.bottom8}>Quick Actions</Heading>
                <QuickActionCard>
                    <QuickAction
                        Icon={PluginsIcon}
                        text="Manage Plugins"
                        action={() => SettingsRouter.openUserSettings("bandit_plugins_panel")}
                    />
                    <QuickAction
                        Icon={SafetyIcon}
                        text="Privacy Centre"
                        action={() => SettingsRouter.openUserSettings("bandit_privacy_panel")}
                    />
                    <QuickAction
                        Icon={PaintbrushIcon}
                        text="Edit QuickCSS"
                        action={() => VencordNative.quickCss.openEditor()}
                    />
                    <QuickAction
                        Icon={LogIcon}
                        text="Notification Log"
                        action={openNotificationLogModal}
                    />
                    {!IS_WEB && (
                        <>
                            <QuickAction
                                Icon={FolderIcon}
                                text="Open Settings Folder"
                                action={() => VencordNative.settings.openFolder()}
                            />
                            <QuickAction
                                Icon={RestartIcon}
                                text="Relaunch Client"
                                action={relaunch}
                            />
                        </>
                    )}
                </QuickActionCard>
            </section>

            <Divider className="bandit-divider" />

            <section className="bandit-section">
                <Heading tag="h3" className={Margins.bottom8}>Core Controls</Heading>
                <Paragraph className="bandit-section-desc">
                    Quick access to essential client preferences. Detailed options live in each dedicated Bandit section.
                </Paragraph>

                <div className="bandit-switch-list">
                    <FormSwitch
                        className="bandit-form-switch"
                        title="Enable Custom CSS"
                        description="Load your configured QuickCSS stylesheet on startup."
                        value={settings.useQuickCss}
                        hideBorder
                        onChange={value => {
                            settings.useQuickCss = value;
                        }}
                    />
                    <FormSwitch
                        className="bandit-form-switch"
                        title="Block Discord Analytics"
                        description={NoTrack.settings.def.disableAnalytics.description}
                        value={disableAnalytics}
                        hideBorder
                        onChange={value => {
                            NoTrack.settings.store.disableAnalytics = value;
                            promptToRestart("relaunch");
                        }}
                    />
                    <FormSwitch
                        className="bandit-form-switch"
                        title="Local Diagnostic Logging"
                        description="Write Bandit diagnostic events to the local developer console only. Nothing is sent externally."
                        value={banditConfig.privacy.localDiagnosticsEnabled}
                        hideBorder
                        onChange={value => {
                            banditConfig.privacy.localDiagnosticsEnabled = value;
                        }}
                    />
                </div>
            </section>

            <Divider className="bandit-divider" />

            <section className="bandit-section">
                <Heading tag="h3" className={Margins.bottom8}>More Settings</Heading>
                <div className="bandit-shortcuts">
                    <Button
                        variant="secondary"
                        size="small"
                        onClick={() => SettingsRouter.openUserSettings("bandit_appearance_panel")}
                    >
                        Themes &amp; Appearance
                    </Button>
                    <Button
                        variant="secondary"
                        size="small"
                        onClick={() => SettingsRouter.openUserSettings("bandit_notifications_panel")}
                    >
                        Notifications
                    </Button>
                    <Button
                        variant="secondary"
                        size="small"
                        onClick={() => SettingsRouter.openUserSettings("bandit_keybinds_panel")}
                    >
                        Keybinds
                    </Button>
                    <Button
                        variant="secondary"
                        size="small"
                        onClick={() => SettingsRouter.openUserSettings("bandit_developer_panel")}
                    >
                        Developer Settings
                    </Button>
                    <Button
                        variant="secondary"
                        size="small"
                        onClick={() => SettingsRouter.openUserSettings("bandit_updates_panel")}
                    >
                        Updates
                    </Button>
                    <Button
                        variant="secondary"
                        size="small"
                        onClick={() => SettingsRouter.openUserSettings("bandit_about_panel")}
                    >
                        About Bandit
                    </Button>
                </div>
            </section>
        </SettingsTab>
    );
}

export default wrapTab(OverviewTab, "Bandit Overview");
