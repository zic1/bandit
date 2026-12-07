/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useSettings } from "@api/Settings";
import { validatePluginManifest } from "@bandit/api/manifest";
import { BanditPluginManager, useBanditPlugins } from "@bandit/api/runtime";
import { BANDIT_VERSION, getBanditBuildInfo } from "@bandit/core/brand";
import { BANDIT_PERMISSION_IDS } from "@bandit/permissions/types";
import { openBanditPluginModal } from "@bandit/settings/components/BanditPluginDetailsModal";
import { listBanditStorageKeys, useBanditConfig } from "@bandit/storage/store";
import { Button } from "@components/Button";
import { Divider } from "@components/Divider";
import { Flex } from "@components/Flex";
import { FormSwitch } from "@components/FormSwitch";
import { Heading } from "@components/Heading";
import { Paragraph } from "@components/Paragraph";
import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import { Margins } from "@utils/margins";
import { promptToRestart } from "@utils/promptToRestart";
import { SettingsRouter, showToast, useCallback, useEffect, useState } from "@webpack/common";

const DEV_SETTINGS_PATHS: Array<"enableReactDevtools" | "disableBackgroundOptimization"> = [
    "enableReactDevtools",
    "disableBackgroundOptimization"
];
const DIAGNOSTICS_PATHS = ["privacy.localDiagnosticsEnabled"];

function DeveloperTab() {
    const info = getBanditBuildInfo();
    const settings = useSettings(DEV_SETTINGS_PATHS);
    const banditConfig = useBanditConfig(DIAGNOSTICS_PATHS);
    const plugins = useBanditPlugins();
    const [storageKeys, setStorageKeys] = useState<string[]>([]);

    const refreshKeys = useCallback(() => {
        void listBanditStorageKeys()
            .then(keys => setStorageKeys(keys.map(String)))
            .catch(() => setStorageKeys([]));
    }, []);

    useEffect(() => {
        refreshKeys();
    }, [refreshKeys]);

    const handleReloadPlugin = async (pluginId: string, pluginName: string) => {
        const res = await BanditPluginManager.reload(pluginId);
        if (res.ok) {
            showToast({ text: `Reloaded ${pluginName}.`, variant: "success" });
        } else {
            showToast({ text: res.error ?? `Failed to reload ${pluginName}.`, variant: "critical" });
        }
    };

    const handleValidateAll = () => {
        const failures: string[] = [];
        for (const plugin of plugins) {
            const check = validatePluginManifest(plugin.definition.rawManifest, BANDIT_VERSION);
            if (!check.ok) {
                failures.push(`${plugin.id}: ${check.errors.join("; ")}`);
            }
        }

        if (failures.length === 0) {
            showToast({ text: `All ${plugins.length} native Bandit plugin manifest(s) are valid.`, variant: "success" });
        } else {
            showToast({ text: `Manifest errors: ${failures.join(" | ")}`, variant: "critical" });
        }
    };

    return (
        <SettingsTab>
            <section className="bandit-section">
                <Heading tag="h3" className={Margins.bottom8}>Developer Controls</Heading>
                <div className="bandit-switch-list">
                    <FormSwitch
                        className="bandit-form-switch"
                        title="Local Diagnostic Logging"
                        description="Keep Bandit diagnostic logs local to the browser console."
                        value={banditConfig.privacy.localDiagnosticsEnabled}
                        hideBorder
                        onChange={value => {
                            banditConfig.privacy.localDiagnosticsEnabled = value;
                        }}
                    />

                    {!IS_WEB && (
                        <FormSwitch
                            className="bandit-form-switch"
                            title="Enable React Developer Tools"
                            description="Load React DevTools in desktop developer sessions. Requires restart."
                            value={settings.enableReactDevtools}
                            hideBorder
                            onChange={value => {
                                settings.enableReactDevtools = value;
                                promptToRestart("relaunch");
                            }}
                        />
                    )}

                    {IS_DISCORD_DESKTOP && (
                        <FormSwitch
                            className="bandit-form-switch"
                            title="Disable Background Optimization"
                            description="Keeps the desktop window updating while unfocused to prevent unloading or disconnects."
                            value={settings.disableBackgroundOptimization}
                            hideBorder
                            onChange={value => {
                                settings.disableBackgroundOptimization = value;
                                promptToRestart("relaunch");
                            }}
                        />
                    )}
                </div>
            </section>

            <Divider className="bandit-divider" />

            <section className="bandit-section">
                <Heading tag="h3" className={Margins.bottom8}>Native Plugin Tools</Heading>
                <Paragraph className="bandit-section-desc">
                    Validate manifests, inspect runtime errors, and reload enabled native Bandit plugins during development.
                </Paragraph>

                <div className="bandit-dev-list">
                    {plugins.map(plugin => (
                        <div key={plugin.id} className="bandit-dev-plugin-row">
                            <div className="bandit-dev-plugin-info">
                                <div className="bandit-permission-title-line">
                                    <strong>{plugin.manifest.name}</strong>
                                    <code className="bandit-mono">{plugin.id}@{plugin.manifest.version}</code>
                                    <span className={`bandit-status-pill bandit-status-${plugin.status}`}>
                                        {plugin.status}
                                    </span>
                                </div>
                                {plugin.lastError && (
                                    <div className="bandit-setting-desc" style={{ color: "var(--text-danger)" }}>
                                        {plugin.lastError}
                                    </div>
                                )}
                            </div>

                            <div className="bandit-row-control">
                                <Button
                                    variant="secondary"
                                    size="xs"
                                    disabled={!plugin.enabled}
                                    onClick={() => void handleReloadPlugin(plugin.id, plugin.manifest.name)}
                                >
                                    Reload
                                </Button>
                                <Button
                                    variant="secondary"
                                    size="xs"
                                    onClick={() => openBanditPluginModal(plugin, "overview")}
                                >
                                    Inspect
                                </Button>
                            </div>
                        </div>
                    ))}
                </div>

                <Flex gap="8px" className={`bandit-wrap-actions ${Margins.top16}`}>
                    <Button variant="secondary" size="small" onClick={handleValidateAll}>
                        Validate All Manifests
                    </Button>
                    {!IS_STANDALONE && (
                        <Button
                            variant="secondary"
                            size="small"
                            onClick={() => SettingsRouter.openUserSettings("vencord_patch_helper_panel")}
                        >
                            Open Patch Helper
                        </Button>
                    )}
                </Flex>
            </section>

            <Divider className="bandit-divider" />

            <section className="bandit-section">
                <Heading tag="h3" className={Margins.bottom8}>Runtime &amp; Storage Diagnostics</Heading>
                <dl className="bandit-detail-list">
                    <div className="bandit-detail-row">
                        <dt>Build Mode</dt>
                        <dd className="bandit-mono">{info.isDev ? "Development" : "Production"}</dd>
                    </div>
                    <div className="bandit-detail-row">
                        <dt>Platform</dt>
                        <dd className="bandit-mono">{info.platform}</dd>
                    </div>
                    <div className="bandit-detail-row">
                        <dt>Git Commit</dt>
                        <dd className="bandit-mono">{info.gitHash}</dd>
                    </div>
                    <div className="bandit-detail-row">
                        <dt>SDK Permissions</dt>
                        <dd className="bandit-mono">{BANDIT_PERMISSION_IDS.join(", ")}</dd>
                    </div>
                    <div className="bandit-detail-row">
                        <dt>BanditData Keys</dt>
                        <dd className="bandit-mono">
                            {storageKeys.length ? storageKeys.join(", ") : "(empty)"}
                        </dd>
                    </div>
                </dl>

                <div className={Margins.top16}>
                    <Button variant="secondary" size="small" onClick={refreshKeys}>
                        Refresh Storage Keys
                    </Button>
                </div>
            </section>
        </SettingsTab>
    );
}

export default wrapTab(DeveloperTab, "Developer Settings");
