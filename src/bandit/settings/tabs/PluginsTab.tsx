/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BanditPluginSnapshot } from "@bandit/api/lifecycle";
import { BANDIT_OFFICIAL_REPOSITORY } from "@bandit/api/marketplace";
import { BanditPluginManager, useBanditPlugins } from "@bandit/api/runtime";
import { BANDIT_VERSION } from "@bandit/core/constants";
import { openBanditPermissionApprovalModal } from "@bandit/settings/components/BanditPluginApprovalModal";
import { BanditPluginCard } from "@bandit/settings/components/BanditPluginCard";
import { openBanditPluginModal } from "@bandit/settings/components/BanditPluginDetailsModal";
import { Heading } from "@components/Heading";
import { Paragraph } from "@components/Paragraph";
import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import { Margins } from "@utils/margins";
import { promptToRestart } from "@utils/promptToRestart";
import { Select, showToast, TabBar, TextInput, useMemo, useState } from "@webpack/common";

type PluginManagerTab = "installed" | "disabled" | "available" | "updates";
type CategoryFilter = "all" | "privacy" | "utility" | "appearance" | "developer" | "other";
type SortOption = "name" | "status" | "permissions";

function PluginsTab() {
    const plugins = useBanditPlugins();
    const [activeTab, setActiveTab] = useState<PluginManagerTab>("installed");
    const [search, setSearch] = useState("");
    const [category, setCategory] = useState<CategoryFilter>("all");
    const [sortBy, setSortBy] = useState<SortOption>("name");

    const disabledPlugins = useMemo(() => plugins.filter(p => !p.enabled), [plugins]);

    const filteredPlugins = useMemo(() => {
        const base = activeTab === "disabled" ? disabledPlugins : plugins;
        const q = search.trim().toLowerCase();

        const list = base.filter(plugin => {
            if (category !== "all" && plugin.manifest.category !== category) return false;
            if (!q) return true;

            return (
                plugin.manifest.name.toLowerCase().includes(q) ||
                plugin.manifest.id.toLowerCase().includes(q) ||
                plugin.manifest.description.toLowerCase().includes(q) ||
                plugin.manifest.author.toLowerCase().includes(q) ||
                plugin.manifest.tags.some(t => t.toLowerCase().includes(q))
            );
        });

        return [...list].sort((a, b) => {
            if (sortBy === "status") {
                return Number(b.enabled) - Number(a.enabled) || a.manifest.name.localeCompare(b.manifest.name);
            }
            if (sortBy === "permissions") {
                return b.manifest.permissions.length - a.manifest.permissions.length || a.manifest.name.localeCompare(b.manifest.name);
            }
            return a.manifest.name.localeCompare(b.manifest.name);
        });
    }, [activeTab, disabledPlugins, plugins, search, category, sortBy]);

    const handleToggle = async (plugin: BanditPluginSnapshot, nextEnabled: boolean) => {
        if (nextEnabled) {
            const res = await BanditPluginManager.enable(plugin.id);
            if (!res.ok) {
                if (res.missingPermissions?.length) {
                    openBanditPermissionApprovalModal(plugin, res.missingPermissions);
                    return;
                }
                showToast({ text: res.error ?? `Failed to enable ${plugin.manifest.name}.`, variant: "critical" });
                return;
            }
            if (res.requiresRestart) {
                promptToRestart("reload");
            }
        } else {
            const res = await BanditPluginManager.disable(plugin.id);
            if (!res.ok) {
                showToast({ text: res.error ?? `Failed to disable ${plugin.manifest.name}.`, variant: "critical" });
                return;
            }
            if (res.requiresRestart) {
                promptToRestart("reload");
            }
        }
    };

    return (
        <SettingsTab>
            <Paragraph className="bandit-section-desc">
                Enable native Bandit plugins with default settings immediately, or use the cog button on any plugin to customize it.
            </Paragraph>

            <TabBar
                type="top"
                look="brand"
                className="bandit-page-tab-bar"
                selectedItem={activeTab}
                onItemSelect={setActiveTab}
            >
                <TabBar.Item className="bandit-page-tab-item" id="installed">
                    Installed ({plugins.length})
                </TabBar.Item>
                <TabBar.Item className="bandit-page-tab-item" id="disabled">
                    Disabled ({disabledPlugins.length})
                </TabBar.Item>
                <TabBar.Item className="bandit-page-tab-item" id="available">
                    Available
                </TabBar.Item>
                <TabBar.Item className="bandit-page-tab-item" id="updates">
                    Updates (0)
                </TabBar.Item>
            </TabBar>

            {(activeTab === "installed" || activeTab === "disabled") && (
                <>
                    <div className="bandit-plugin-toolbar">
                        <div className="bandit-plugin-search">
                            <TextInput
                                placeholder="Search Bandit plugins..."
                                value={search}
                                onChange={setSearch}
                            />
                        </div>
                        <Select
                            options={[
                                { label: "All Categories", value: "all", default: true },
                                { label: "Privacy", value: "privacy" },
                                { label: "Utility", value: "utility" },
                                { label: "Appearance", value: "appearance" },
                                { label: "Developer", value: "developer" },
                                { label: "Other", value: "other" }
                            ]}
                            serialize={String}
                            select={setCategory}
                            isSelected={v => v === category}
                            closeOnSelect={true}
                        />
                        <Select
                            options={[
                                { label: "Sort: Name", value: "name", default: true },
                                { label: "Sort: Status", value: "status" },
                                { label: "Sort: Permissions", value: "permissions" }
                            ]}
                            serialize={String}
                            select={setSortBy}
                            isSelected={v => v === sortBy}
                            closeOnSelect={true}
                        />
                    </div>

                    {filteredPlugins.length === 0 ? (
                        <Paragraph className={`bandit-empty-state ${Margins.top16}`}>
                            {activeTab === "disabled" && disabledPlugins.length === 0
                                ? "All installed Bandit plugins are currently enabled."
                                : "No Bandit plugins match your current search or filter."}
                        </Paragraph>
                    ) : (
                        <div className="bandit-plugin-grid">
                            {filteredPlugins.map(plugin => (
                                <BanditPluginCard
                                    key={plugin.id}
                                    plugin={plugin}
                                    onToggle={handleToggle}
                                    onOpenDetails={openBanditPluginModal}
                                />
                            ))}
                        </div>
                    )}
                </>
            )}

            {activeTab === "available" && (
                <section className="bandit-section">
                    <Heading tag="h3" className={Margins.bottom8}>Bandit Plugin Directory</Heading>
                    <Paragraph className="bandit-prose">
                        Bandit&apos;s independent plugin directory will publish signed manifests with SHA-256 integrity verification and upfront permission disclosures.
                        Remote downloading and execution of third-party packages is intentionally disabled until package verification is complete.
                    </Paragraph>
                    <dl className="bandit-detail-list">
                        <div className="bandit-detail-row">
                            <dt>Directory</dt>
                            <dd>{BANDIT_OFFICIAL_REPOSITORY.name}</dd>
                        </div>
                        <div className="bandit-detail-row">
                            <dt>Repository</dt>
                            <dd className="bandit-mono">{BANDIT_OFFICIAL_REPOSITORY.url}</dd>
                        </div>
                        <div className="bandit-detail-row">
                            <dt>Client Version</dt>
                            <dd className="bandit-mono">Bandit {BANDIT_VERSION}</dd>
                        </div>
                    </dl>
                </section>
            )}

            {activeTab === "updates" && (
                <section className="bandit-section">
                    <Heading tag="h3" className={Margins.bottom8}>Plugin Updates</Heading>
                    <Paragraph className="bandit-prose">
                        All {plugins.length} installed built-in Bandit plugin(s) match Bandit {BANDIT_VERSION}.
                        External plugin update checks will activate once the Bandit plugin directory is enabled.
                    </Paragraph>
                </section>
            )}
        </SettingsTab>
    );
}

export default wrapTab(PluginsTab, "Bandit Plugins");
