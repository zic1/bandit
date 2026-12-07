/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useSettings } from "@api/Settings";
import { getBanditBuildInfo } from "@bandit/core/brand";
import { Button } from "@components/Button";
import { Divider } from "@components/Divider";
import { FormSwitch } from "@components/FormSwitch";
import { Heading } from "@components/Heading";
import { Paragraph } from "@components/Paragraph";
import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import { Margins } from "@utils/margins";
import { SettingsRouter } from "@webpack/common";

const UPDATE_SETTINGS_PATHS: Array<"autoUpdate" | "autoUpdateNotification"> = [
    "autoUpdate",
    "autoUpdateNotification"
];

function UpdatesTab() {
    const info = getBanditBuildInfo();
    const settings = useSettings(UPDATE_SETTINGS_PATHS);

    return (
        <SettingsTab>
            <section className="bandit-section">
                <Heading tag="h3" className={Margins.bottom8}>Build Provenance</Heading>
                <dl className="bandit-detail-list">
                    <div className="bandit-detail-row">
                        <dt>Bandit Version</dt>
                        <dd className="bandit-mono">{info.version}</dd>
                    </div>
                    <div className="bandit-detail-row">
                        <dt>Upstream Foundation</dt>
                        <dd className="bandit-mono">Vencord {info.upstreamVersion}</dd>
                    </div>
                    <div className="bandit-detail-row">
                        <dt>Commit</dt>
                        <dd className="bandit-mono">{info.gitHash}</dd>
                    </div>
                    <div className="bandit-detail-row">
                        <dt>Repository</dt>
                        <dd className="bandit-mono">{info.gitRemote}</dd>
                    </div>
                    <div className="bandit-detail-row">
                        <dt>Platform</dt>
                        <dd className="bandit-mono">{info.platform}</dd>
                    </div>
                </dl>
            </section>

            {!IS_WEB && !IS_UPDATER_DISABLED && (
                <>
                    <Divider className="bandit-divider" />
                    <section className="bandit-section">
                        <Heading tag="h3" className={Margins.bottom8}>Update Preferences</Heading>
                        <div className="bandit-switch-list">
                            <FormSwitch
                                className="bandit-form-switch"
                                title="Automatically Update"
                                description="Automatically download and apply updates when available."
                                value={settings.autoUpdate}
                                hideBorder
                                onChange={value => {
                                    settings.autoUpdate = value;
                                }}
                            />
                            <FormSwitch
                                className="bandit-form-switch"
                                title="Show Update Notifications"
                                description="Notify when an update has been downloaded and is ready to apply."
                                value={settings.autoUpdateNotification}
                                hideBorder
                                onChange={value => {
                                    settings.autoUpdateNotification = value;
                                }}
                            />
                        </div>

                        <div className={Margins.top16}>
                            <Button
                                variant="secondary"
                                size="small"
                                onClick={() => SettingsRouter.openUserSettings("vencord_updater_panel")}
                            >
                                Open Updater Details
                            </Button>
                        </div>
                    </section>
                </>
            )}

            <Divider className="bandit-divider" />

            <Paragraph className="bandit-footnote">
                Independent Bandit release channels and signed update verification are planned for a future release milestone.
            </Paragraph>
        </SettingsTab>
    );
}

export default wrapTab(UpdatesTab, "Bandit Updates");
