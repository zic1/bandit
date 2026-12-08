/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BanditPluginSnapshot } from "@bandit/api/lifecycle";
import { BANDIT_PERMISSIONS } from "@bandit/permissions/types";
import { BanditIcon } from "@bandit/settings/icons";
import { CogWheel, InfoIcon, PaintbrushIcon, PatchHelperIcon, PluginsIcon, SafetyIcon } from "@components/Icons";
import { Paragraph } from "@components/Paragraph";
import { Switch } from "@components/Switch";
import { Text } from "@components/Text";
import { SettingsRouter } from "@webpack/common";

interface BanditPluginCardProps {
    plugin: BanditPluginSnapshot;
    onToggle(plugin: BanditPluginSnapshot, nextEnabled: boolean): void;
    onOpenDetails(plugin: BanditPluginSnapshot, initialTab?: "settings" | "permissions" | "overview"): void;
}

function CategoryIcon({ category }: { category: BanditPluginSnapshot["manifest"]["category"]; }) {
    switch (category) {
        case "privacy":
            return <SafetyIcon width={16} height={16} />;
        case "appearance":
            return <PaintbrushIcon width={16} height={16} />;
        case "developer":
            return <PatchHelperIcon width={16} height={16} />;
        case "utility":
            return <PluginsIcon width={16} height={16} />;
        default:
            return <BanditIcon width={16} height={16} />;
    }
}

function getStatusLabel(status: BanditPluginSnapshot["status"]): string {
    switch (status) {
        case "active":
            return "Active";
        case "awaiting-permissions":
            return "Approval Needed";
        case "restart-required":
            return "Restart Required";
        case "error":
            return "Error";
        default:
            return "Disabled";
    }
}

export function BanditPluginCard({ plugin, onToggle, onOpenDetails }: BanditPluginCardProps) {
    const { manifest, definition, status, enabled, grantedPermissions, lastError } = plugin;
    const hasSettings = Boolean(
        definition.settingsPagePanelKey ||
        (definition.settings && Object.keys(definition.settings).length > 0)
    );
    const totalPermissions = manifest.permissions.length;
    const elevatedCount = manifest.permissions.filter(p => BANDIT_PERMISSIONS[p.permission].risk === "elevated").length;

    const handleOpenSettings = () => {
        if (definition.settingsPagePanelKey) {
            SettingsRouter.openUserSettings(definition.settingsPagePanelKey);
            return;
        }
        onOpenDetails(plugin, "settings");
    };

    return (
        <article className={`bandit-plugin-card ${enabled ? "bandit-plugin-card-active" : ""}`}>
            <div className="bandit-plugin-card-top">
                <div className="bandit-plugin-card-title-row">
                    <div className="bandit-plugin-icon" aria-hidden="true">
                        <CategoryIcon category={manifest.category} />
                    </div>
                    <div className="bandit-plugin-heading">
                        <div className="bandit-plugin-name-line">
                            <Text weight="semibold" size="md" className="bandit-plugin-name">
                                {manifest.name}
                            </Text>
                            <span className="bandit-version-tag">v{manifest.version}</span>
                        </div>
                        <div className="bandit-plugin-author">by {manifest.author}</div>
                    </div>
                </div>

                <div className="bandit-plugin-controls">
                    {hasSettings && (
                        <button
                            type="button"
                            className="bandit-icon-button"
                            title={`${manifest.name} Settings`}
                            aria-label={`${manifest.name} Settings`}
                            onClick={handleOpenSettings}
                        >
                            <CogWheel width={18} height={18} />
                        </button>
                    )}
                    <button
                        type="button"
                        className="bandit-icon-button"
                        title={`${manifest.name} Details`}
                        aria-label={`${manifest.name} Details`}
                        onClick={() => onOpenDetails(plugin, "overview")}
                    >
                        <InfoIcon width={18} height={18} />
                    </button>
                    <Switch
                        checked={enabled}
                        onChange={next => onToggle(plugin, next)}
                    />
                </div>
            </div>

            <Paragraph className="bandit-plugin-description">
                {manifest.description}
            </Paragraph>

            {lastError && (
                <div className="bandit-plugin-error" role="alert">
                    <strong>Error:</strong> {lastError}
                </div>
            )}

            <div className="bandit-plugin-card-footer">
                <span className={`bandit-status-pill bandit-status-${status}`}>
                    {getStatusLabel(status)}
                </span>

                <button
                    type="button"
                    className="bandit-perm-link"
                    onClick={() => onOpenDetails(plugin, "permissions")}
                >
                    {totalPermissions === 0
                        ? "No permissions"
                        : `${grantedPermissions.length}/${totalPermissions} permissions${elevatedCount > 0 ? ` · ${elevatedCount} elevated` : ""}`}
                </button>
            </div>
        </article>
    );
}
