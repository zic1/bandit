/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { BANDIT_SECURITY_BOUNDARY_NOTE } from "@bandit/permissions/types";
import { clearBanditStorage, exportBanditStorage, useBanditConfig } from "@bandit/storage/store";
import { Button } from "@components/Button";
import { Card } from "@components/Card";
import { Divider } from "@components/Divider";
import { Flex } from "@components/Flex";
import { FormSwitch } from "@components/FormSwitch";
import { Heading } from "@components/Heading";
import { Paragraph } from "@components/Paragraph";
import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import NoTrack from "@plugins/_core/noTrack";
import { Margins } from "@utils/margins";
import { promptToRestart } from "@utils/promptToRestart";
import { saveFile } from "@utils/web";
import { SettingsRouter, showToast, useState } from "@webpack/common";

const DIAGNOSTICS_PATHS = ["privacy.localDiagnosticsEnabled"];

function PrivacyTab() {
    const { disableAnalytics, allowBadgeTracking } = NoTrack.settings.use(["disableAnalytics", "allowBadgeTracking"]);
    const banditConfig = useBanditConfig(DIAGNOSTICS_PATHS);
    const [confirmClear, setConfirmClear] = useState(false);

    const handleExport = async () => {
        try {
            const payload = await exportBanditStorage();
            const filename = `bandit-local-data-${new Date().toISOString().slice(0, 10)}.json`;
            const bytes = new TextEncoder().encode(payload);

            if (IS_DISCORD_DESKTOP) {
                DiscordNative.fileManager.saveWithDialog(bytes, filename);
            } else {
                saveFile(new File([bytes], filename, { type: "application/json" }));
            }

            showToast({ text: "Exported Bandit local storage snapshot.", variant: "success" });
        } catch (err) {
            showToast({ text: `Failed to export Bandit data: ${String(err)}`, variant: "critical" });
        }
    };

    const handleClear = async () => {
        try {
            await clearBanditStorage();
            setConfirmClear(false);
            showToast({ text: "Cleared Bandit local storage.", variant: "success" });
        } catch (err) {
            showToast({ text: `Failed to clear Bandit data: ${String(err)}`, variant: "critical" });
        }
    };

    return (
        <SettingsTab>
            <Card className={Margins.bottom20}>
                <Heading tag="h4" className={Margins.bottom8}>Transparent Telemetry Policy</Heading>
                <Paragraph>
                    Bandit does not include built-in analytics, remote telemetry endpoints, or automatic crash reporting.
                    Discord tracking prevention below runs locally on your device.
                </Paragraph>
            </Card>

            <section className="bandit-section">
                <Heading tag="h3" className={Margins.bottom8}>Discord Tracking Controls</Heading>
                <div className="bandit-switch-list">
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
                        title="Allow Discord Badge Progress Events"
                        description={NoTrack.settings.def.allowBadgeTracking.description}
                        value={allowBadgeTracking}
                        disabled={!disableAnalytics}
                        hideBorder
                        onChange={value => {
                            NoTrack.settings.store.allowBadgeTracking = value;
                            promptToRestart("relaunch");
                        }}
                    />
                </div>
            </section>

            <Divider className="bandit-divider" />

            <section className="bandit-section">
                <Heading tag="h3" className={Margins.bottom8}>Plugin Permission Framework</Heading>
                <Paragraph className="bandit-prose">
                    Every native Bandit plugin declares the SDK capabilities it requires along with a reason.
                    Sensitive permissions require your explicit approval before a plugin can start, and revoking a permission stops the plugin immediately.
                </Paragraph>
                <Card variant="warning" className={Margins.bottom16}>
                    <Heading tag="h5" className={Margins.bottom8}>Shared Renderer Security Boundary</Heading>
                    <Paragraph>{BANDIT_SECURITY_BOUNDARY_NOTE}</Paragraph>
                </Card>
                <Button
                    variant="secondary"
                    size="small"
                    onClick={() => SettingsRouter.openUserSettings("bandit_plugins_panel")}
                >
                    Manage Plugin Permissions in Plugins
                </Button>
            </section>

            <Divider className="bandit-divider" />

            <section className="bandit-section">
                <Heading tag="h3" className={Margins.bottom8}>Diagnostics</Heading>
                <div className="bandit-switch-list">
                    <FormSwitch
                        className="bandit-form-switch"
                        title="Local Diagnostic Logging"
                        description="Keep Bandit diagnostic logs local to the browser console. Nothing is transmitted externally."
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
                <Heading tag="h3" className={Margins.bottom8}>Local Bandit Data</Heading>
                <Paragraph className="bandit-section-desc">
                    Bandit stores its configuration and plugin namespaces locally in an isolated IndexedDB database (<code>BanditData</code>).
                </Paragraph>
                <Flex gap="8px" className="bandit-wrap-actions">
                    <Button variant="primary" size="small" onClick={handleExport}>
                        Export Bandit Data
                    </Button>
                    {!confirmClear ? (
                        <Button variant="dangerSecondary" size="small" onClick={() => setConfirmClear(true)}>
                            Clear Bandit Storage
                        </Button>
                    ) : (
                        <>
                            <Button variant="dangerPrimary" size="small" onClick={handleClear}>
                                Confirm Clear Storage
                            </Button>
                            <Button variant="secondary" size="small" onClick={() => setConfirmClear(false)}>
                                Cancel
                            </Button>
                        </>
                    )}
                </Flex>
            </section>
        </SettingsTab>
    );
}

export default wrapTab(PrivacyTab, "Privacy Centre");
