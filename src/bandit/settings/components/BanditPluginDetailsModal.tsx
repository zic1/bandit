/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BanditPluginSnapshot } from "@bandit/api/lifecycle";
import { BanditPluginManager, useBanditPlugins } from "@bandit/api/runtime";
import { BanditSettingDefinition, groupPluginSettings } from "@bandit/api/settings";
import {
    BANDIT_PERMISSIONS,
    BANDIT_SECURITY_BOUNDARY_NOTE,
    BanditPermission
} from "@bandit/permissions/types";
import { countPluginStorageKeys, createPluginStorage } from "@bandit/storage/pluginStorage";
import { Button } from "@components/Button";
import { Card } from "@components/Card";
import { Divider } from "@components/Divider";
import { Flex } from "@components/Flex";
import { FormSwitch } from "@components/FormSwitch";
import { Heading } from "@components/Heading";
import { Paragraph } from "@components/Paragraph";
import { Switch } from "@components/Switch";
import { Margins } from "@utils/margins";
import { saveFile } from "@utils/web";
import { Modal, openModal, Select, showToast, Slider, TabBar, TextInput, useEffect, useState } from "@webpack/common";

type ModalTab = "settings" | "permissions" | "overview";

interface BanditPluginModalContentProps {
    pluginId: string;
    initialTab: ModalTab;
    onClose(): void;
}

function SettingControl({
    plugin,
    settingKey,
    def
}: {
    plugin: BanditPluginSnapshot;
    settingKey: string;
    def: BanditSettingDefinition;
}) {
    const currentValue = plugin.settings[settingKey];

    switch (def.type) {
        case "info":
            return (
                <Card variant={def.tone === "warning" ? "warning" : "normal"}>
                    <Heading tag="h5" className={Margins.bottom8}>{def.label}</Heading>
                    {def.description && <Paragraph>{def.description}</Paragraph>}
                </Card>
            );

        case "boolean":
            return (
                <FormSwitch
                    className="bandit-form-switch"
                    title={def.label}
                    description={def.description}
                    value={Boolean(currentValue)}
                    disabled={def.disabled}
                    hideBorder
                    onChange={val => {
                        BanditPluginManager.setSetting(plugin.id, settingKey, val);
                    }}
                />
            );

        case "string":
            return (
                <div className="bandit-setting-field">
                    <div className="bandit-setting-label">{def.label}</div>
                    {def.description && <div className="bandit-setting-desc">{def.description}</div>}
                    <TextInput
                        value={String(currentValue ?? "")}
                        placeholder={def.placeholder}
                        disabled={def.disabled}
                        onChange={val => {
                            BanditPluginManager.setSetting(plugin.id, settingKey, val);
                        }}
                    />
                </div>
            );

        case "number":
            return (
                <div className="bandit-setting-field">
                    <div className="bandit-setting-label">{def.label}</div>
                    {def.description && <div className="bandit-setting-desc">{def.description}</div>}
                    <TextInput
                        value={String(currentValue ?? def.default)}
                        placeholder={def.placeholder}
                        disabled={def.disabled}
                        onChange={val => {
                            const parsed = Number(val);
                            if (Number.isFinite(parsed)) {
                                BanditPluginManager.setSetting(plugin.id, settingKey, parsed);
                            }
                        }}
                    />
                </div>
            );

        case "select":
            return (
                <div className="bandit-setting-field">
                    <div className="bandit-setting-label">{def.label}</div>
                    {def.description && <div className="bandit-setting-desc">{def.description}</div>}
                    <Select
                        options={[...def.options]}
                        isDisabled={def.disabled}
                        serialize={String}
                        isSelected={v => v === currentValue}
                        select={val => {
                            BanditPluginManager.setSetting(plugin.id, settingKey, val);
                        }}
                        closeOnSelect={true}
                    />
                </div>
            );

        case "slider": {
            const numericVal = typeof currentValue === "number" ? currentValue : def.default;
            const markers = def.markers
                ? [...def.markers]
                : [def.min, Math.round((def.min + def.max) / 2), def.max];
            const unit = def.unit ?? "";

            return (
                <div className="bandit-setting-field bandit-slider-field">
                    <div className="bandit-setting-label">
                        {def.label} ({numericVal}{unit})
                    </div>
                    {def.description && <div className="bandit-setting-desc">{def.description}</div>}
                    <Slider
                        disabled={def.disabled}
                        minValue={def.min}
                        maxValue={def.max}
                        markers={markers}
                        stickToMarkers={Boolean(def.stickToMarkers)}
                        initialValue={numericVal}
                        onValueChange={val => {
                            const snapped = def.step ? Math.round(val / def.step) * def.step : Math.round(val);
                            BanditPluginManager.setSetting(plugin.id, settingKey, snapped);
                        }}
                        onValueRender={val => `${Math.round(val)}${unit}`}
                        onMarkerRender={val => `${val}${unit}`}
                    />
                </div>
            );
        }

        case "button":
            return (
                <div className="bandit-setting-button-row">
                    <div className="bandit-setting-button-text">
                        <div className="bandit-setting-label">{def.label}</div>
                        {def.description && <div className="bandit-setting-desc">{def.description}</div>}
                    </div>
                    <Button
                        variant={def.variant === "danger" ? "dangerPrimary" : def.variant === "primary" ? "primary" : "secondary"}
                        size="small"
                        disabled={def.disabled}
                        onClick={async () => {
                            const res = await BanditPluginManager.invokeSettingButton(plugin.id, settingKey);
                            if (!res.ok && res.error) {
                                showToast({ text: res.error, variant: "critical" });
                            }
                        }}
                    >
                        {def.buttonLabel}
                    </Button>
                </div>
            );
    }
}

function BanditPluginModalContent({ pluginId, initialTab, onClose }: BanditPluginModalContentProps) {
    const plugins = useBanditPlugins();
    const plugin = plugins.find(p => p.id === pluginId);

    const hasSettings = Boolean(plugin?.definition.settings && Object.keys(plugin.definition.settings).length > 0);
    const defaultTab: ModalTab = initialTab === "settings" && !hasSettings ? "permissions" : initialTab;
    const [activeTab, setActiveTab] = useState<ModalTab>(defaultTab);
    const [storageCount, setStorageCount] = useState<number>(0);
    const [confirmClear, setConfirmClear] = useState(false);
    const [confirmUninstall, setConfirmUninstall] = useState(false);

    useEffect(() => {
        if (!plugin) return;
        void countPluginStorageKeys(plugin.id, BanditPluginManager.storageBackend)
            .then(setStorageCount)
            .catch(() => setStorageCount(0));
    }, [plugin?.id, plugin?.started]);

    if (!plugin) {
        return <Paragraph>Plugin is no longer registered.</Paragraph>;
    }

    const { manifest, definition, grantedPermissions, missingSensitivePermissions } = plugin;

    const togglePermission = async (permission: BanditPermission, nextGranted: boolean) => {
        if (nextGranted) {
            BanditPluginManager.grantPermissions(plugin.id, [permission]);
            showToast({ text: `Granted "${permission}" to ${manifest.name}.`, variant: "success" });
        } else {
            await BanditPluginManager.revokePermission(plugin.id, permission);
            showToast({ text: `Revoked "${permission}" from ${manifest.name}.`, variant: "success" });
        }
    };

    const approveAllAndEnable = async () => {
        BanditPluginManager.grantPermissions(
            plugin.id,
            manifest.permissions.map(p => p.permission)
        );
        const res = await BanditPluginManager.enable(plugin.id);
        if (res.ok) {
            showToast({ text: `${manifest.name} enabled.`, variant: "success" });
        } else {
            showToast({ text: res.error ?? "Failed to enable plugin.", variant: "critical" });
        }
    };

    const handleExportStorage = async () => {
        try {
            const storage = createPluginStorage(plugin.id, BanditPluginManager.storageBackend);
            const data = await storage.exportData();
            const payload = JSON.stringify({
                pluginId: plugin.id,
                version: manifest.version,
                exportedAt: new Date().toISOString(),
                data
            }, null, 4);
            const filename = `bandit-plugin-${plugin.id}-${new Date().toISOString().slice(0, 10)}.json`;
            const bytes = new TextEncoder().encode(payload);

            if (IS_DISCORD_DESKTOP) {
                DiscordNative.fileManager.saveWithDialog(bytes, filename);
            } else {
                saveFile(new File([bytes], filename, { type: "application/json" }));
            }
            showToast({ text: `Exported storage for ${manifest.name}.`, variant: "success" });
        } catch (err) {
            showToast({ text: `Failed to export plugin storage: ${String(err)}`, variant: "critical" });
        }
    };

    const handleClearStorage = async () => {
        const removed = await BanditPluginManager.clearPluginStorage(plugin.id);
        setStorageCount(0);
        setConfirmClear(false);
        showToast({ text: `Removed ${removed} stored entry(s) for ${manifest.name}.`, variant: "success" });
    };

    const handleUninstall = async () => {
        const res = await BanditPluginManager.unregister(plugin.id, { purgeStorage: true });
        if (!res.ok) {
            showToast({ text: res.error ?? "Failed to uninstall plugin.", variant: "critical" });
            return;
        }
        showToast({ text: `Uninstalled ${manifest.name} and cleared its storage.`, variant: "success" });
        onClose();
    };

    const groupedSettings = definition.settings ? groupPluginSettings(definition.settings) : [];

    return (
        <div className="bandit-modal-body">
            <TabBar
                type="top"
                look="brand"
                className="bandit-modal-tab-bar"
                selectedItem={activeTab}
                onItemSelect={setActiveTab}
            >
                {hasSettings && (
                    <TabBar.Item className="bandit-modal-tab-item" id="settings">
                        Settings
                    </TabBar.Item>
                )}
                <TabBar.Item className="bandit-modal-tab-item" id="permissions">
                    Permissions ({grantedPermissions.length}/{manifest.permissions.length})
                </TabBar.Item>
                <TabBar.Item className="bandit-modal-tab-item" id="overview">
                    Details &amp; Data
                </TabBar.Item>
            </TabBar>

            {activeTab === "settings" && groupedSettings.length > 0 && (
                <div className="bandit-modal-section">
                    {groupedSettings.map(({ group, entries }, idx) => (
                        <div key={group}>
                            {idx > 0 && <Divider className="bandit-divider" />}
                            <section className="bandit-section">
                                <Heading tag="h4" className={Margins.bottom16}>{group}</Heading>
                                <div className="bandit-setting-group">
                                    {entries.map(([key, def]) => (
                                        <SettingControl
                                            key={key}
                                            plugin={plugin}
                                            settingKey={key}
                                            def={def}
                                        />
                                    ))}
                                </div>
                            </section>
                        </div>
                    ))}
                </div>
            )}

            {activeTab === "permissions" && (
                <div className="bandit-modal-section">
                    <Card variant="warning" className={Margins.bottom16}>
                        <Heading tag="h5" className={Margins.bottom8}>Security Boundary Notice</Heading>
                        <Paragraph>{BANDIT_SECURITY_BOUNDARY_NOTE}</Paragraph>
                    </Card>

                    {missingSensitivePermissions.length > 0 && (
                        <div className="bandit-inline-callout">
                            <div>
                                <div className="bandit-setting-label">Approval required before enabling</div>
                                <div className="bandit-setting-desc">
                                    {manifest.name} requests {missingSensitivePermissions.length} sensitive permission(s).
                                </div>
                            </div>
                            <Button variant="primary" size="small" onClick={approveAllAndEnable}>
                                Approve &amp; Enable
                            </Button>
                        </div>
                    )}

                    {manifest.permissions.length === 0 ? (
                        <Paragraph className="bandit-section-desc">
                            This plugin does not declare any SDK permissions.
                        </Paragraph>
                    ) : (
                        <div className="bandit-permission-list">
                            {manifest.permissions.map(decl => {
                                const desc = BANDIT_PERMISSIONS[decl.permission];
                                const granted = grantedPermissions.includes(decl.permission);

                                return (
                                    <div key={decl.permission} className="bandit-permission-row">
                                        <div className="bandit-permission-info">
                                            <div className="bandit-permission-title-line">
                                                <strong>{desc.label}</strong>
                                                <code className="bandit-mono">{decl.permission}</code>
                                                <span className={`bandit-risk-badge bandit-risk-${desc.risk}`}>
                                                    {desc.risk}
                                                </span>
                                            </div>
                                            <div className="bandit-setting-desc">
                                                <strong>Why requested:</strong> {decl.reason}
                                            </div>
                                            <div className="bandit-setting-desc">
                                                {desc.enforcementNote}
                                            </div>
                                        </div>

                                        <div className="bandit-row-control">
                                            <Switch
                                                checked={granted}
                                                onChange={val => void togglePermission(decl.permission, val)}
                                            />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {activeTab === "overview" && (
                <div className="bandit-modal-section">
                    <dl className="bandit-detail-list">
                        <div className="bandit-detail-row">
                            <dt>Plugin ID</dt>
                            <dd className="bandit-mono">{manifest.id}</dd>
                        </div>
                        <div className="bandit-detail-row">
                            <dt>Version</dt>
                            <dd className="bandit-mono">{manifest.version}</dd>
                        </div>
                        <div className="bandit-detail-row">
                            <dt>Author</dt>
                            <dd>{manifest.author}</dd>
                        </div>
                        <div className="bandit-detail-row">
                            <dt>Source</dt>
                            <dd>{plugin.source}</dd>
                        </div>
                        {manifest.minBanditVersion && (
                            <div className="bandit-detail-row">
                                <dt>Min Bandit Version</dt>
                                <dd className="bandit-mono">{manifest.minBanditVersion}</dd>
                            </div>
                        )}
                        <div className="bandit-detail-row">
                            <dt>Dependencies</dt>
                            <dd className="bandit-mono">
                                {manifest.dependencies.length
                                    ? manifest.dependencies.map(d => d.minVersion ? `${d.id} >= ${d.minVersion}` : d.id).join(", ")
                                    : "None"}
                            </dd>
                        </div>
                        {manifest.repository && (
                            <div className="bandit-detail-row">
                                <dt>Repository</dt>
                                <dd className="bandit-mono">{manifest.repository}</dd>
                            </div>
                        )}
                    </dl>

                    <Divider className="bandit-divider" />

                    <section className="bandit-section">
                        <Heading tag="h4" className={Margins.bottom8}>Plugin Storage</Heading>
                        <Paragraph className="bandit-section-desc">
                            Namespace <code>plugin:{plugin.id}:</code> holds {storageCount} key(s). Disabling a plugin stops future execution and does not undo actions already performed.
                        </Paragraph>

                        <Flex gap="8px" className="bandit-wrap-actions">
                            <Button variant="secondary" size="small" onClick={handleExportStorage}>
                                Export Plugin Data
                            </Button>
                            {!confirmClear ? (
                                <Button variant="dangerSecondary" size="small" onClick={() => setConfirmClear(true)}>
                                    Clear Plugin Storage
                                </Button>
                            ) : (
                                <>
                                    <Button variant="dangerPrimary" size="small" onClick={handleClearStorage}>
                                        Confirm Clear Storage
                                    </Button>
                                    <Button variant="secondary" size="small" onClick={() => setConfirmClear(false)}>
                                        Cancel
                                    </Button>
                                </>
                            )}
                        </Flex>
                    </section>

                    {plugin.removable && (
                        <>
                            <Divider className="bandit-divider" />
                            <section className="bandit-section">
                                <Heading tag="h4" className={Margins.bottom8}>Uninstall Plugin</Heading>
                                <Paragraph className="bandit-section-desc">
                                    Uninstalling removes this plugin from Bandit and deletes its namespaced storage.
                                </Paragraph>
                                {!confirmUninstall ? (
                                    <Button variant="dangerPrimary" size="small" onClick={() => setConfirmUninstall(true)}>
                                        Uninstall {manifest.name}
                                    </Button>
                                ) : (
                                    <Flex gap="8px" className="bandit-wrap-actions">
                                        <Button variant="dangerPrimary" size="small" onClick={handleUninstall}>
                                            Confirm Uninstall
                                        </Button>
                                        <Button variant="secondary" size="small" onClick={() => setConfirmUninstall(false)}>
                                            Cancel
                                        </Button>
                                    </Flex>
                                )}
                            </section>
                        </>
                    )}
                </div>
            )}
        </div>
    );
}

/**
 * Opens the native Discord modal showing settings, permissions, and storage details for a Bandit plugin.
 */
export function openBanditPluginModal(
    plugin: BanditPluginSnapshot,
    initialTab: ModalTab = "overview"
): void {
    openModal(props => (
        <Modal
            {...props}
            size="lg"
            title={
                <div className="bandit-modal-header">
                    <Heading tag="h3">{plugin.manifest.name}</Heading>
                    <span className="bandit-version-tag">v{plugin.manifest.version}</span>
                </div>
            }
            subtitle={<Paragraph>{plugin.manifest.description}</Paragraph>}
        >
            <BanditPluginModalContent
                pluginId={plugin.id}
                initialTab={initialTab}
                onClose={props.onClose}
            />
        </Modal>
    ));
}
