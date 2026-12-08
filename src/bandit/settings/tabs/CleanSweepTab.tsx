/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { BanditPluginManager, useBanditPlugins } from "@bandit/api/runtime";
import {
    CleanSweepController,
    CleanSweepStateSnapshot,
    getActiveCleanSweepController,
    subscribeCleanSweepAvailability
} from "@bandit/plugins/cleanSweep/controller";
import type { BanditChannelInfo } from "@bandit/sdk";
import { LOCAL_ARCHIVE_DISCLAIMER, MessageExportFormat } from "@bandit/services/exportService";
import type { CleanupJobHistoryEntry } from "@bandit/services/jobHistory";
import {
    CleanupFilterCriteria,
    CleanupMessageTypeFilter,
    CleanupMode,
    parseKeywords
} from "@bandit/services/messageScanner";
import { openBanditPermissionApprovalModal } from "@bandit/settings/components/BanditPluginApprovalModal";
import { openBanditPluginModal } from "@bandit/settings/components/BanditPluginDetailsModal";
import { openCleanSweepConfirmModal } from "@bandit/settings/components/CleanSweepConfirmModal";
import { Button } from "@components/Button";
import { Card } from "@components/Card";
import { Divider } from "@components/Divider";
import { Flex } from "@components/Flex";
import { FormSwitch } from "@components/FormSwitch";
import { Heading } from "@components/Heading";
import { ClockIcon, CogWheel, DeleteIcon, HistoryIcon, SafetyIcon, SearchIcon } from "@components/Icons";
import { Paragraph } from "@components/Paragraph";
import { QuickAction, QuickActionCard } from "@components/settings/QuickAction";
import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import { Margins } from "@utils/margins";
import { saveFile } from "@utils/web";
import { Select, showToast, TabBar, TextInput, useEffect, useMemo, useState } from "@webpack/common";

type CleanSweepView = "overview" | "new" | "preview" | "progress" | "history";
type RecentPreset = "1h" | "24h" | "7d" | "30d" | "custom";

const PRESET_MS: Record<Exclude<RecentPreset, "custom">, number> = {
    "1h": 3_600_000,
    "24h": 86_400_000,
    "7d": 7 * 86_400_000,
    "30d": 30 * 86_400_000
};

function formatDateRangeLabel(filters: CleanupFilterCriteria): string {
    const start = filters.startTimestamp ? new Date(filters.startTimestamp).toLocaleString() : "Beginning";
    const end = filters.endTimestamp ? new Date(filters.endTimestamp).toLocaleString() : "Now";
    if (!filters.startTimestamp && !filters.endTimestamp) return "All available history (up to scan limit)";
    return `${start} -> ${end}`;
}

function useCleanSweepRuntime(): { controller: CleanSweepController | null; state: CleanSweepStateSnapshot | null; } {
    const [controller, setController] = useState<CleanSweepController | null>(() => getActiveCleanSweepController());
    const [state, setState] = useState<CleanSweepStateSnapshot | null>(() => getActiveCleanSweepController()?.getState() ?? null);

    useEffect(() => {
        const syncAvailability = () => {
            const next = getActiveCleanSweepController();
            setController(next);
            setState(next?.getState() ?? null);
        };
        syncAvailability();
        return subscribeCleanSweepAvailability(syncAvailability);
    }, []);

    useEffect(() => {
        if (!controller) return;
        const sync = () => setState(controller.getState());
        sync();
        return controller.subscribe(sync);
    }, [controller]);

    return { controller, state };
}

function CleanSweepDisabledView() {
    const plugins = useBanditPlugins();
    const plugin = plugins.find(p => p.id === "bandit.cleansweep");

    const handleEnable = async () => {
        if (!plugin) return;
        const res = await BanditPluginManager.enable(plugin.id);
        if (!res.ok) {
            if (res.missingPermissions?.length) {
                openBanditPermissionApprovalModal(plugin, res.missingPermissions);
                return;
            }
            showToast({ text: res.error ?? "Failed to enable CleanSweep.", variant: "critical" });
        }
    };

    return (
        <SettingsTab>
            <section className="bandit-section">
                <Heading tag="h3" className={Margins.bottom8}>CleanSweep</Heading>
                <Paragraph className="bandit-prose">
                    Take control of your Discord message history. Scan, filter, preview, optionally export locally, and safely remove only your own messages.
                </Paragraph>
                <Card variant="warning" className={Margins.bottom16}>
                    <Heading tag="h5" className={Margins.bottom8}>Plugin Disabled</Heading>
                    <Paragraph>
                        CleanSweep is currently disabled. Enable it and approve its required permissions to scan and manage your message history.
                    </Paragraph>
                </Card>
                <Flex gap="8px" className="bandit-wrap-actions">
                    <Button variant="primary" size="small" onClick={() => void handleEnable()} disabled={!plugin}>
                        Enable CleanSweep
                    </Button>
                    {plugin && (
                        <Button variant="secondary" size="small" onClick={() => openBanditPluginModal(plugin, "permissions")}>
                            Inspect Permissions
                        </Button>
                    )}
                </Flex>
            </section>
        </SettingsTab>
    );
}

function CleanSweepTab() {
    const plugins = useBanditPlugins();
    const plugin = plugins.find(p => p.id === "bandit.cleansweep");
    const { controller, state } = useCleanSweepRuntime();

    const [activeView, setActiveView] = useState<CleanSweepView>("overview");

    // New Cleanup form state
    const [mode, setMode] = useState<CleanupMode>("recent");
    const [jobName, setJobName] = useState("");
    const [selectedGuildIds, setSelectedGuildIds] = useState<string[]>([]);
    const [selectedDmIds, setSelectedDmIds] = useState<string[]>([]);
    const [singleGuildId, setSingleGuildId] = useState<string>("");
    const [singleChannelId, setSingleChannelId] = useState<string>("");
    const [singleDmId, setSingleDmId] = useState<string>("");
    const [recentPreset, setRecentPreset] = useState<RecentPreset>("24h");
    const [customHours, setCustomHours] = useState("48");
    const [startDateStr, setStartDateStr] = useState("");
    const [endDateStr, setEndDateStr] = useState("");
    const [keywordsRaw, setKeywordsRaw] = useState("");
    const [onlyAttachments, setOnlyAttachments] = useState(false);
    const [onlyLinks, setOnlyLinks] = useState(false);
    const [messageType, setMessageType] = useState<CleanupMessageTypeFilter>("all");
    const [skipPinned, setSkipPinned] = useState(() => Boolean(plugin?.settings.skipPinnedByDefault ?? true));
    const [exportFormat, setExportFormat] = useState<MessageExportFormat>(
        () => (plugin?.settings.defaultExportFormat as MessageExportFormat) || "json"
    );
    const [selectedHistoryJob, setSelectedHistoryJob] = useState<CleanupJobHistoryEntry | null>(null);
    const [confirmClearHistory, setConfirmClearHistory] = useState(false);

    const guilds = useMemo(() => controller?.listGuilds() ?? [], [controller, activeView]);
    const dms = useMemo(() => controller?.listDmChannels() ?? [], [controller, activeView]);
    const singleGuildChannels = useMemo(
        () => (controller && singleGuildId ? controller.listGuildChannels(singleGuildId) : []),
        [controller, singleGuildId]
    );

    if (!controller || !state) {
        return <CleanSweepDisabledView />;
    }

    const resolveSelectedLocations = (): BanditChannelInfo[] => {
        if (mode === "channel") {
            const ch = singleGuildChannels.find(c => c.id === singleChannelId);
            return ch ? [ch] : [];
        }

        if (mode === "dm") {
            const dm = dms.find(d => d.id === singleDmId);
            return dm ? [dm] : [];
        }

        const out: BanditChannelInfo[] = [];
        for (const gid of selectedGuildIds) {
            out.push(...controller.listGuildChannels(gid));
        }
        for (const dmId of selectedDmIds) {
            const dm = dms.find(d => d.id === dmId);
            if (dm) out.push(dm);
        }
        return out;
    };

    const buildFilters = (): CleanupFilterCriteria => {
        let startTimestamp: number | null = null;
        let endTimestamp: number | null = null;

        if (mode === "recent") {
            const ms = recentPreset === "custom"
                ? Math.max(1, Number(customHours) || 1) * 3_600_000
                : PRESET_MS[recentPreset];
            startTimestamp = Date.now() - ms;
            endTimestamp = Date.now();
        } else {
            if (startDateStr) {
                const parsed = Date.parse(startDateStr);
                if (Number.isFinite(parsed)) startTimestamp = parsed;
            }
            if (endDateStr) {
                const parsed = Date.parse(endDateStr);
                if (Number.isFinite(parsed)) endTimestamp = parsed;
            }
        }

        return {
            startTimestamp,
            endTimestamp,
            keywords: parseKeywords(keywordsRaw),
            onlyWithAttachments: onlyAttachments,
            onlyWithLinks: onlyLinks,
            messageType,
            skipPinned
        };
    };

    const handleSelectAllAccessible = () => {
        setSelectedGuildIds(guilds.map(g => g.id));
        setSelectedDmIds(dms.map(d => d.id));
    };

    const handleClearLocationSelection = () => {
        setSelectedGuildIds([]);
        setSelectedDmIds([]);
    };

    const toggleIdInList = (id: string, list: string[], setter: (next: string[]) => void) => {
        setter(list.includes(id) ? list.filter(x => x !== id) : [...list, id]);
    };

    const handleStartScan = async () => {
        const locations = resolveSelectedLocations();
        const filters = buildFilters();

        if (
            filters.startTimestamp != null &&
            filters.endTimestamp != null &&
            filters.startTimestamp > filters.endTimestamp
        ) {
            showToast({ text: "Start date must be earlier than end date.", variant: "critical" });
            return;
        }

        const defaultName = jobName.trim() || `CleanSweep — ${mode}`;
        const res = await controller.startScan({
            mode,
            jobName: defaultName,
            locations,
            filters
        });

        if (!res.ok) {
            showToast({ text: res.error ?? "Scan failed.", variant: "critical" });
            return;
        }

        setActiveView("preview");
    };

    const handleExport = () => {
        const res = controller.exportSelected(exportFormat);
        if (!res.ok || !res.content || !res.filename || !res.mimeType) {
            showToast({ text: res.error ?? "Failed to export selected messages.", variant: "critical" });
            return;
        }

        const bytes = new TextEncoder().encode(res.content);
        if (IS_DISCORD_DESKTOP) {
            DiscordNative.fileManager.saveWithDialog(bytes, res.filename);
        } else {
            saveFile(new File([bytes], res.filename, { type: res.mimeType }));
        }
        showToast({ text: `Saved local archive ${res.filename}.`, variant: "success" });
    };

    const handleOpenConfirm = () => {
        if (!state.scanResult) return;
        const selectedMessages = state.scanResult.matches.filter(m => state.selectedMessageIds.has(m.id));
        if (selectedMessages.length === 0) {
            showToast({ text: "Select at least one message before deleting.", variant: "critical" });
            return;
        }

        const affectedLocations = Array.from(new Set(
            selectedMessages.map(m => m.isDm ? m.channelName : `${m.guildName ?? "Server"} / ${m.channelName}`)
        ));

        openCleanSweepConfirmModal({
            jobName: state.scanJobName || "CleanSweep Cleanup",
            messageCount: selectedMessages.length,
            locations: affectedLocations,
            dateRangeLabel: formatDateRangeLabel(state.scanResult.filters),
            exportedFormat: state.lastExportedFormat,
            onConfirm: async () => {
                const res = await controller.startDeletion(true);
                if (!res.ok) {
                    showToast({ text: res.error ?? "Failed to start deletion job.", variant: "critical" });
                    return;
                }
                setActiveView("progress");
            }
        });
    };

    const startQuickMode = (quickMode: CleanupMode, preset?: RecentPreset) => {
        setMode(quickMode);
        if (preset) setRecentPreset(preset);
        setActiveView("new");
    };

    const lastJob = state.history[0] ?? null;
    const progress = state.deletionProgress;
    const completedCount = progress ? progress.deletedCount + progress.alreadyGoneCount + progress.failedCount : 0;
    const progressPct = progress && progress.totalCount > 0
        ? Math.min(100, Math.round((completedCount / progress.totalCount) * 100))
        : 0;

    return (
        <SettingsTab>
            <div className="bandit-cleansweep-top-bar">
                <Paragraph className="bandit-section-desc" style={{ marginBottom: 0 }}>
                    Find, review, optionally archive locally, and delete only messages authored by your own Discord account.
                </Paragraph>
                {plugin && (
                    <Button
                        variant="secondary"
                        size="xs"
                        className="bandit-btn-with-icon"
                        onClick={() => openBanditPluginModal(plugin, "settings")}
                    >
                        <CogWheel width={14} height={14} />
                        <span>Defaults</span>
                    </Button>
                )}
            </div>

            <TabBar
                type="top"
                look="brand"
                className="bandit-page-tab-bar"
                selectedItem={activeView}
                onItemSelect={setActiveView}
            >
                <TabBar.Item className="bandit-page-tab-item" id="overview">
                    Overview
                </TabBar.Item>
                <TabBar.Item className="bandit-page-tab-item" id="new">
                    New Cleanup
                </TabBar.Item>
                <TabBar.Item className="bandit-page-tab-item" id="preview">
                    Preview{state.scanResult ? ` (${state.selectedMessageIds.size})` : ""}
                </TabBar.Item>
                <TabBar.Item className="bandit-page-tab-item" id="progress">
                    Progress{progress && (progress.status === "running" || progress.status === "paused") ? " · Active" : ""}
                </TabBar.Item>
                <TabBar.Item className="bandit-page-tab-item" id="history">
                    History ({state.history.length})
                </TabBar.Item>
            </TabBar>

            {activeView === "overview" && (
                <>
                    <section className="bandit-section">
                        <Heading tag="h3" className={Margins.bottom8}>Quick Cleanup Actions</Heading>
                        <QuickActionCard>
                            <QuickAction
                                Icon={ClockIcon}
                                text="Last 24 Hours"
                                action={() => startQuickMode("recent", "24h")}
                            />
                            <QuickAction
                                Icon={DeleteIcon}
                                text="Channel Cleanup"
                                action={() => startQuickMode("channel")}
                            />
                            <QuickAction
                                Icon={SafetyIcon}
                                text="DM Cleanup"
                                action={() => startQuickMode("dm")}
                            />
                            <QuickAction
                                Icon={SearchIcon}
                                text="Selective Filter"
                                action={() => startQuickMode("selective")}
                            />
                        </QuickActionCard>
                    </section>

                    {progress && (progress.status === "running" || progress.status === "paused") && (
                        <>
                            <Divider className="bandit-divider" />
                            <div className="bandit-inline-callout">
                                <div>
                                    <div className="bandit-setting-label">
                                        {progress.status === "paused" ? "Paused cleanup job ready to resume" : "Cleanup job running"}
                                    </div>
                                    <div className="bandit-setting-desc">
                                        {progress.jobName} — {progress.deletedCount}/{progress.totalCount} deleted, {progress.pendingCount} remaining.
                                    </div>
                                </div>
                                <Button variant="primary" size="small" onClick={() => setActiveView("progress")}>
                                    Open Progress
                                </Button>
                            </div>
                        </>
                    )}

                    <Divider className="bandit-divider" />

                    <section className="bandit-section">
                        <Heading tag="h3" className={Margins.bottom8}>Last Cleanup</Heading>
                        {lastJob ? (
                            <dl className="bandit-detail-list">
                                <div className="bandit-detail-row">
                                    <dt>Job Name</dt>
                                    <dd>{lastJob.name}</dd>
                                </div>
                                <div className="bandit-detail-row">
                                    <dt>Completed</dt>
                                    <dd>{new Date(lastJob.completedAt).toLocaleString()}</dd>
                                </div>
                                <div className="bandit-detail-row">
                                    <dt>Result</dt>
                                    <dd>
                                        {lastJob.deletedCount} deleted · {lastJob.failedCount} failed · {lastJob.scannedCount} scanned ({lastJob.status})
                                    </dd>
                                </div>
                            </dl>
                        ) : (
                            <Paragraph className="bandit-section-desc">
                                No CleanSweep jobs have been run yet. Start a read-only scan in New Cleanup.
                            </Paragraph>
                        )}
                    </section>

                    <Divider className="bandit-divider" />

                    <section className="bandit-section">
                        <Heading tag="h3" className={Margins.bottom8}>How CleanSweep Works &amp; Discord Limits</Heading>
                        <Paragraph className="bandit-prose">
                            CleanSweep separates scanning, previewing, local archiving, explicit confirmation, and sequential deletion so nothing is ever removed by surprise.
                        </Paragraph>
                        <Paragraph className="bandit-prose">
                            Discord restricts bulk deletion to guild channels with Manage Messages and messages under 14 days old. To work reliably and honestly for ordinary user accounts in both servers and DMs, CleanSweep deletes only your own messages one by one while honoring Discord&apos;s actual HTTP 429 rate-limit responses.
                        </Paragraph>
                    </section>
                </>
            )}

            {activeView === "new" && (
                <>
                    <section className="bandit-section">
                        <Heading tag="h3" className={Margins.bottom16}>Cleanup Configuration</Heading>
                        <div className="bandit-setting-group">
                            <div className="bandit-setting-field">
                                <div className="bandit-setting-label">Cleanup Mode</div>
                                <Select
                                    options={[
                                        { label: "Recent Cleanup (Last hour / 24h / 7d / 30d / custom)", value: "recent" },
                                        { label: "Channel Cleanup (Single server channel)", value: "channel" },
                                        { label: "DM Cleanup (Single direct message conversation)", value: "dm" },
                                        { label: "Date Range Cleanup", value: "date-range" },
                                        { label: "Selective Cleanup (Keywords, attachments, links, type)", value: "selective" },
                                        { label: "All Messages (Multiple servers and DMs)", value: "all" }
                                    ]}
                                    serialize={String}
                                    select={setMode}
                                    isSelected={v => v === mode}
                                    closeOnSelect={true}
                                />
                            </div>

                            <div className="bandit-setting-field">
                                <div className="bandit-setting-label">Job Name (optional)</div>
                                <TextInput
                                    placeholder={`e.g. CleanSweep — ${mode}`}
                                    value={jobName}
                                    onChange={setJobName}
                                />
                            </div>
                        </div>
                    </section>

                    <Divider className="bandit-divider" />

                    <section className="bandit-section">
                        <Heading tag="h3" className={Margins.bottom8}>Target Locations</Heading>

                        {mode === "channel" && (
                            <div className="bandit-setting-group">
                                <div className="bandit-setting-field">
                                    <div className="bandit-setting-label">Server</div>
                                    <Select
                                        placeholder="Choose a server..."
                                        options={guilds.map(g => ({ label: g.name, value: g.id }))}
                                        serialize={String}
                                        select={gid => {
                                            setSingleGuildId(gid);
                                            setSingleChannelId("");
                                        }}
                                        isSelected={v => v === singleGuildId}
                                        closeOnSelect={true}
                                    />
                                </div>
                                {singleGuildId && (
                                    <div className="bandit-setting-field">
                                        <div className="bandit-setting-label">Channel</div>
                                        <Select
                                            placeholder="Choose a channel..."
                                            options={singleGuildChannels.map(ch => ({
                                                label: ch.accessible ? ch.name : `${ch.name} (Inaccessible)`,
                                                value: ch.id
                                            }))}
                                            serialize={String}
                                            select={setSingleChannelId}
                                            isSelected={v => v === singleChannelId}
                                            closeOnSelect={true}
                                        />
                                    </div>
                                )}
                            </div>
                        )}

                        {mode === "dm" && (
                            <div className="bandit-setting-field">
                                <div className="bandit-setting-label">Direct Message Conversation</div>
                                <div className="bandit-setting-desc">
                                    CleanSweep will only delete messages authored by you. The other participant&apos;s messages are never touched.
                                </div>
                                <Select
                                    placeholder="Choose a DM conversation..."
                                    options={dms.map(dm => ({ label: dm.name, value: dm.id }))}
                                    serialize={String}
                                    select={setSingleDmId}
                                    isSelected={v => v === singleDmId}
                                    closeOnSelect={true}
                                />
                            </div>
                        )}

                        {mode !== "channel" && mode !== "dm" && (
                            <>
                                <Paragraph className="bandit-section-desc">
                                    Choose one or more servers and DMs. Inaccessible channels or unavailable history are skipped and reported in the scan summary.
                                </Paragraph>
                                <Flex gap="8px" className={`bandit-wrap-actions ${Margins.bottom16}`}>
                                    <Button variant="secondary" size="xs" onClick={handleSelectAllAccessible}>
                                        Select All Accessible Locations
                                    </Button>
                                    <Button variant="secondary" size="xs" onClick={handleClearLocationSelection}>
                                        Clear Selection
                                    </Button>
                                </Flex>

                                <div className="bandit-location-columns">
                                    <div className="bandit-location-box">
                                        <div className="bandit-setting-label">Servers ({selectedGuildIds.length}/{guilds.length})</div>
                                        <div className="bandit-check-list">
                                            {guilds.length === 0 ? (
                                                <div className="bandit-setting-desc">No servers loaded.</div>
                                            ) : (
                                                guilds.map(g => (
                                                    <label key={g.id} className="bandit-check-row">
                                                        <input
                                                            type="checkbox"
                                                            checked={selectedGuildIds.includes(g.id)}
                                                            onChange={() => toggleIdInList(g.id, selectedGuildIds, setSelectedGuildIds)}
                                                        />
                                                        <span>{g.name}</span>
                                                    </label>
                                                ))
                                            )}
                                        </div>
                                    </div>

                                    <div className="bandit-location-box">
                                        <div className="bandit-setting-label">Direct Messages ({selectedDmIds.length}/{dms.length})</div>
                                        <div className="bandit-check-list">
                                            {dms.length === 0 ? (
                                                <div className="bandit-setting-desc">No DM conversations loaded.</div>
                                            ) : (
                                                dms.map(dm => (
                                                    <label key={dm.id} className="bandit-check-row">
                                                        <input
                                                            type="checkbox"
                                                            checked={selectedDmIds.includes(dm.id)}
                                                            onChange={() => toggleIdInList(dm.id, selectedDmIds, setSelectedDmIds)}
                                                        />
                                                        <span>{dm.name}</span>
                                                    </label>
                                                ))
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </>
                        )}
                    </section>

                    <Divider className="bandit-divider" />

                    <section className="bandit-section">
                        <Heading tag="h3" className={Margins.bottom16}>Time Window &amp; Filters</Heading>
                        <div className="bandit-setting-group">
                            {mode === "recent" ? (
                                <>
                                    <div className="bandit-setting-field">
                                        <div className="bandit-setting-label">Recent Period</div>
                                        <Select
                                            options={[
                                                { label: "Last Hour", value: "1h" },
                                                { label: "Last 24 Hours", value: "24h" },
                                                { label: "Last 7 Days", value: "7d" },
                                                { label: "Last 30 Days", value: "30d" },
                                                { label: "Custom Duration (hours)", value: "custom" }
                                            ]}
                                            serialize={String}
                                            select={setRecentPreset}
                                            isSelected={v => v === recentPreset}
                                            closeOnSelect={true}
                                        />
                                    </div>
                                    {recentPreset === "custom" && (
                                        <div className="bandit-setting-field">
                                            <div className="bandit-setting-label">Custom Hours Lookback</div>
                                            <TextInput
                                                value={customHours}
                                                placeholder="48"
                                                onChange={setCustomHours}
                                            />
                                        </div>
                                    )}
                                </>
                            ) : (
                                <div className="bandit-date-grid">
                                    <div className="bandit-setting-field">
                                        <div className="bandit-setting-label">Start Date (optional)</div>
                                        <input
                                            type="datetime-local"
                                            className="bandit-date-input"
                                            value={startDateStr}
                                            onChange={e => setStartDateStr(e.currentTarget.value)}
                                        />
                                    </div>
                                    <div className="bandit-setting-field">
                                        <div className="bandit-setting-label">End Date (optional)</div>
                                        <input
                                            type="datetime-local"
                                            className="bandit-date-input"
                                            value={endDateStr}
                                            onChange={e => setEndDateStr(e.currentTarget.value)}
                                        />
                                    </div>
                                </div>
                            )}

                            <div className="bandit-setting-field">
                                <div className="bandit-setting-label">Keywords (optional)</div>
                                <div className="bandit-setting-desc">
                                    Comma-separated terms matched case-insensitively against message text and attachment filenames.
                                </div>
                                <TextInput
                                    placeholder="e.g. password, invite, screenshot"
                                    value={keywordsRaw}
                                    onChange={setKeywordsRaw}
                                />
                            </div>

                            <div className="bandit-setting-field">
                                <div className="bandit-setting-label">Message Type</div>
                                <Select
                                    options={[
                                        { label: "All user-deletable types (Standard & Replies)", value: "all" },
                                        { label: "Standard messages only", value: "default" },
                                        { label: "Replies only", value: "reply" }
                                    ]}
                                    serialize={String}
                                    select={setMessageType}
                                    isSelected={v => v === messageType}
                                    closeOnSelect={true}
                                />
                            </div>

                            <div className="bandit-switch-list">
                                <FormSwitch
                                    className="bandit-form-switch"
                                    title="Only Messages with Attachments"
                                    description="Match only your messages that include uploaded files or images."
                                    value={onlyAttachments}
                                    hideBorder
                                    onChange={setOnlyAttachments}
                                />
                                <FormSwitch
                                    className="bandit-form-switch"
                                    title="Only Messages Containing Links"
                                    description="Match only your messages containing http(s) URLs."
                                    value={onlyLinks}
                                    hideBorder
                                    onChange={setOnlyLinks}
                                />
                                <FormSwitch
                                    className="bandit-form-switch"
                                    title="Exclude Pinned Messages"
                                    description="Skip pinned messages when scanning."
                                    value={skipPinned}
                                    hideBorder
                                    onChange={setSkipPinned}
                                />
                            </div>
                        </div>
                    </section>

                    <Divider className="bandit-divider" />

                    {state.scanning && state.scanProgress ? (
                        <Card className={Margins.bottom16}>
                            <Heading tag="h4" className={Margins.bottom8}>Scanning (Read-Only)...</Heading>
                            <Paragraph className={Margins.bottom8}>
                                Location {state.scanProgress.locationsCompleted + 1} of {state.scanProgress.locationsTotal}: <strong>{state.scanProgress.currentLocationName}</strong>
                            </Paragraph>
                            <Paragraph className="bandit-section-desc">
                                Scanned {state.scanProgress.messagesScanned} message(s) · {state.scanProgress.matchingCount} match(es) · {state.scanProgress.unprocessableCount} unprocessable
                                {state.scanProgress.statusMessage ? ` · ${state.scanProgress.statusMessage}` : ""}
                            </Paragraph>
                            <Button variant="dangerSecondary" size="small" onClick={() => controller.cancelScan()}>
                                Cancel Scan
                            </Button>
                        </Card>
                    ) : (
                        <Flex gap="8px" className="bandit-wrap-actions">
                            <Button variant="primary" size="small" onClick={() => void handleStartScan()}>
                                Scan Messages (Read-Only)
                            </Button>
                        </Flex>
                    )}
                </>
            )}

            {activeView === "preview" && (
                <>
                    {!state.scanResult ? (
                        <section className="bandit-section">
                            <Paragraph className="bandit-section-desc">
                                No scan results available yet. Configure a cleanup in New Cleanup and run a read-only scan first.
                            </Paragraph>
                            <div>
                                <Button variant="secondary" size="small" onClick={() => setActiveView("new")}>
                                    Go to New Cleanup
                                </Button>
                            </div>
                        </section>
                    ) : (
                        <>
                            <section className="bandit-section">
                                <Heading tag="h3" className={Margins.bottom8}>Scan Summary</Heading>
                                <dl className="bandit-detail-list">
                                    <div className="bandit-detail-row">
                                        <dt>Locations Scanned</dt>
                                        <dd>{state.scanResult.scannedLocations.length} accessible · {state.scanResult.inaccessibleLocations.length} inaccessible</dd>
                                    </div>
                                    <div className="bandit-detail-row">
                                        <dt>Messages Scanned</dt>
                                        <dd>{state.scanResult.messagesScanned}</dd>
                                    </div>
                                    <div className="bandit-detail-row">
                                        <dt>Matching Own Messages</dt>
                                        <dd>{state.scanResult.matches.length} matched · <strong>{state.selectedMessageIds.size}</strong> selected</dd>
                                    </div>
                                    <div className="bandit-detail-row">
                                        <dt>Cannot Be Processed</dt>
                                        <dd>{state.scanResult.unprocessable.length} (system or excluded messages)</dd>
                                    </div>
                                    <div className="bandit-detail-row">
                                        <dt>Date Range</dt>
                                        <dd>{formatDateRangeLabel(state.scanResult.filters)}</dd>
                                    </div>
                                </dl>

                                {state.scanResult.inaccessibleLocations.length > 0 && (
                                    <Card variant="warning" className={Margins.top16}>
                                        <Heading tag="h5" className={Margins.bottom8}>
                                            Inaccessible Locations ({state.scanResult.inaccessibleLocations.length})
                                        </Heading>
                                        <Paragraph>
                                            {state.scanResult.inaccessibleLocations
                                                .slice(0, 8)
                                                .map(loc => `${loc.guildName ? `${loc.guildName} / ` : ""}${loc.channelName} (${loc.reason})`)
                                                .join("; ")}
                                        </Paragraph>
                                    </Card>
                                )}
                            </section>

                            <Divider className="bandit-divider" />

                            <section className="bandit-section">
                                <Heading tag="h3" className={Margins.bottom8}>Optional Local Export</Heading>
                                <Paragraph className="bandit-section-desc">
                                    {LOCAL_ARCHIVE_DISCLAIMER}
                                </Paragraph>
                                <div className="bandit-export-bar">
                                    <Select
                                        options={[
                                            { label: "JSON (.json)", value: "json" },
                                            { label: "CSV (.csv)", value: "csv" },
                                            { label: "Plain Text (.txt)", value: "txt" }
                                        ]}
                                        serialize={String}
                                        select={setExportFormat}
                                        isSelected={v => v === exportFormat}
                                        closeOnSelect={true}
                                    />
                                    <Button
                                        variant="secondary"
                                        size="small"
                                        disabled={state.selectedMessageIds.size === 0}
                                        onClick={handleExport}
                                    >
                                        Export Selected Locally
                                    </Button>
                                </div>
                            </section>

                            <Divider className="bandit-divider" />

                            <section className="bandit-section">
                                <div className="bandit-preview-header">
                                    <Heading tag="h3">Matched Messages ({state.scanResult.matches.length})</Heading>
                                    <Flex gap="8px" className="bandit-wrap-actions">
                                        <Button variant="secondary" size="xs" onClick={() => controller.selectAllMatches()}>
                                            Select All
                                        </Button>
                                        <Button variant="secondary" size="xs" onClick={() => controller.deselectAllMatches()}>
                                            Deselect All
                                        </Button>
                                    </Flex>
                                </div>

                                {state.scanResult.matches.length === 0 ? (
                                    <Paragraph className="bandit-section-desc">
                                        No own messages matched the selected locations and filters.
                                    </Paragraph>
                                ) : (
                                    <div className="bandit-preview-list">
                                        {state.scanResult.matches.slice(0, 200).map(msg => {
                                            const checked = state.selectedMessageIds.has(msg.id);
                                            const loc = msg.isDm
                                                ? msg.channelName
                                                : `${msg.guildName ?? "Server"} / ${msg.channelName}`;

                                            return (
                                                <label key={msg.id} className="bandit-preview-row">
                                                    <input
                                                        type="checkbox"
                                                        checked={checked}
                                                        onChange={() => controller.toggleMessageSelection(msg.id)}
                                                    />
                                                    <div className="bandit-preview-body">
                                                        <div className="bandit-preview-meta">
                                                            <strong>{loc}</strong>
                                                            <span>{new Date(msg.timestamp).toLocaleString()}</span>
                                                            {msg.attachments.length > 0 && (
                                                                <span className="bandit-accent-pill">
                                                                    {msg.attachments.length} attachment{msg.attachments.length === 1 ? "" : "s"}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="bandit-preview-text">
                                                            {msg.content || "(no text content)"}
                                                        </div>
                                                    </div>
                                                </label>
                                            );
                                        })}
                                        {state.scanResult.matches.length > 200 && (
                                            <Paragraph className="bandit-footnote">
                                                Showing first 200 of {state.scanResult.matches.length} matched messages in preview. All selected messages remain included in export and deletion.
                                            </Paragraph>
                                        )}
                                    </div>
                                )}

                                <Flex gap="8px" className={`bandit-wrap-actions ${Margins.top16}`}>
                                    <Button
                                        variant="dangerPrimary"
                                        size="small"
                                        disabled={state.selectedMessageIds.size === 0}
                                        onClick={handleOpenConfirm}
                                    >
                                        Review &amp; Delete Selected ({state.selectedMessageIds.size})
                                    </Button>
                                    <Button variant="secondary" size="small" onClick={() => setActiveView("new")}>
                                        Adjust Filters
                                    </Button>
                                </Flex>
                            </section>
                        </>
                    )}
                </>
            )}

            {activeView === "progress" && (
                <section className="bandit-section">
                    {!progress ? (
                        <Paragraph className="bandit-section-desc">
                            No active cleanup job. Run a scan in New Cleanup and confirm deletion in Preview to begin.
                        </Paragraph>
                    ) : (
                        <>
                            <div className="bandit-preview-header">
                                <Heading tag="h3">{progress.jobName}</Heading>
                                <span className={`bandit-status-pill bandit-status-${progress.status === "running" ? "active" : progress.status === "paused" ? "awaiting-permissions" : progress.status === "completed" ? "active" : "error"}`}>
                                    {progress.status.replaceAll("_", " ")}
                                </span>
                            </div>

                            <div className="bandit-progress-track" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
                                <div className="bandit-progress-fill" style={{ width: `${progressPct}%` }} />
                            </div>

                            <Paragraph className="bandit-section-desc">
                                {progressPct}% processed · {progress.deletedCount} deleted · {progress.alreadyGoneCount} already gone · {progress.failedCount} failed · {progress.pendingCount} remaining
                                {progress.statusNote ? ` — ${progress.statusNote}` : ""}
                            </Paragraph>

                            <Flex gap="8px" className={`bandit-wrap-actions ${Margins.bottom16}`}>
                                {progress.status === "running" && (
                                    <Button variant="secondary" size="small" onClick={() => void controller.pauseDeletion()}>
                                        Pause
                                    </Button>
                                )}
                                {progress.status === "paused" && (
                                    <Button variant="primary" size="small" onClick={() => void controller.resumeDeletion()}>
                                        Resume
                                    </Button>
                                )}
                                {(progress.status === "running" || progress.status === "paused") && (
                                    <Button variant="dangerPrimary" size="small" onClick={() => void controller.cancelDeletion()}>
                                        Cancel Job
                                    </Button>
                                )}
                                {progress.status !== "running" && progress.failedCount > 0 && (
                                    <Button
                                        variant="secondary"
                                        size="small"
                                        onClick={async () => {
                                            const res = await controller.retryFailed();
                                            if (!res.ok && res.error) {
                                                showToast({ text: res.error, variant: "critical" });
                                            }
                                        }}
                                    >
                                        Retry Failed ({progress.failedCount})
                                    </Button>
                                )}
                            </Flex>

                            {progress.failedItems.length > 0 && (
                                <>
                                    <Divider className="bandit-divider" />
                                    <Heading tag="h4" className={Margins.bottom8}>Failed Messages ({progress.failedItems.length})</Heading>
                                    <div className="bandit-dev-list">
                                        {progress.failedItems.slice(0, 30).map(item => (
                                            <div key={item.messageId} className="bandit-dev-plugin-row">
                                                <div className="bandit-dev-plugin-info">
                                                    <div className="bandit-permission-title-line">
                                                        <strong>{item.locationLabel}</strong>
                                                        <code className="bandit-mono">{item.messageId}</code>
                                                    </div>
                                                    <div className="bandit-setting-desc">{item.error}</div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </>
                            )}
                        </>
                    )}
                </section>
            )}

            {activeView === "history" && (
                <section className="bandit-section">
                    <div className="bandit-preview-header">
                        <Heading tag="h3">Cleanup History</Heading>
                        {state.history.length > 0 && (
                            !confirmClearHistory ? (
                                <Button variant="dangerSecondary" size="xs" onClick={() => setConfirmClearHistory(true)}>
                                    Clear History
                                </Button>
                            ) : (
                                <Flex gap="6px">
                                    <Button
                                        variant="dangerPrimary"
                                        size="xs"
                                        onClick={async () => {
                                            await controller.clearHistory();
                                            setSelectedHistoryJob(null);
                                            setConfirmClearHistory(false);
                                            showToast({ text: "Cleared CleanSweep job history.", variant: "success" });
                                        }}
                                    >
                                        Confirm Clear
                                    </Button>
                                    <Button variant="secondary" size="xs" onClick={() => setConfirmClearHistory(false)}>
                                        Cancel
                                    </Button>
                                </Flex>
                            )
                        )}
                    </div>

                    <Paragraph className="bandit-section-desc">
                        Job history stores counts, dates, and location names locally. Message content is never retained in history.
                    </Paragraph>

                    {state.history.length === 0 ? (
                        <Paragraph className="bandit-empty-state">No cleanup jobs recorded yet.</Paragraph>
                    ) : (
                        <div className="bandit-dev-list">
                            {state.history.map(job => (
                                <div key={job.id} className="bandit-dev-plugin-row">
                                    <div className="bandit-dev-plugin-info">
                                        <div className="bandit-permission-title-line">
                                            <HistoryIcon width={14} height={14} />
                                            <strong>{job.name}</strong>
                                            <span className={`bandit-status-pill bandit-status-${job.status === "completed" ? "active" : job.status === "cancelled" ? "disabled" : "error"}`}>
                                                {job.status.replaceAll("_", " ")}
                                            </span>
                                        </div>
                                        <div className="bandit-setting-desc">
                                            {new Date(job.startedAt).toLocaleString()} · {job.locations.length} location(s) · {job.scannedCount} scanned · {job.deletedCount} deleted · {job.failedCount} failed
                                        </div>
                                    </div>
                                    <div className="bandit-row-control">
                                        <Button
                                            variant="secondary"
                                            size="xs"
                                            onClick={() => setSelectedHistoryJob(selectedHistoryJob?.id === job.id ? null : job)}
                                        >
                                            {selectedHistoryJob?.id === job.id ? "Hide" : "Details"}
                                        </Button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}

                    {selectedHistoryJob && (
                        <>
                            <Divider className="bandit-divider" />
                            <Heading tag="h4" className={Margins.bottom8}>Job Details — {selectedHistoryJob.name}</Heading>
                            <dl className="bandit-detail-list">
                                <div className="bandit-detail-row">
                                    <dt>Mode</dt>
                                    <dd>{selectedHistoryJob.mode}</dd>
                                </div>
                                <div className="bandit-detail-row">
                                    <dt>Started</dt>
                                    <dd>{new Date(selectedHistoryJob.startedAt).toLocaleString()}</dd>
                                </div>
                                <div className="bandit-detail-row">
                                    <dt>Finished</dt>
                                    <dd>{new Date(selectedHistoryJob.completedAt).toLocaleString()}</dd>
                                </div>
                                <div className="bandit-detail-row">
                                    <dt>Locations</dt>
                                    <dd>{selectedHistoryJob.locations.join(", ") || "None"}</dd>
                                </div>
                                <div className="bandit-detail-row">
                                    <dt>Counts</dt>
                                    <dd>
                                        {selectedHistoryJob.scannedCount} scanned · {selectedHistoryJob.scheduledCount} scheduled · {selectedHistoryJob.deletedCount} deleted · {selectedHistoryJob.alreadyGoneCount} already gone · {selectedHistoryJob.failedCount} failed
                                    </dd>
                                </div>
                                <div className="bandit-detail-row">
                                    <dt>Exported Archive</dt>
                                    <dd>{selectedHistoryJob.exportedFormat ? selectedHistoryJob.exportedFormat.toUpperCase() : "None"}</dd>
                                </div>
                            </dl>

                            {selectedHistoryJob.failureSamples.length > 0 && (
                                <div className={Margins.top16}>
                                    <Heading tag="h5" className={Margins.bottom8}>Recorded Failures</Heading>
                                    <div className="bandit-dev-list">
                                        {selectedHistoryJob.failureSamples.map(sample => (
                                            <div key={sample.messageId} className="bandit-dev-plugin-row">
                                                <div className="bandit-dev-plugin-info">
                                                    <div className="bandit-permission-title-line">
                                                        <strong>{sample.locationLabel}</strong>
                                                        <code className="bandit-mono">{sample.messageId}</code>
                                                    </div>
                                                    <div className="bandit-setting-desc">{sample.error}</div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </>
                    )}
                </section>
            )}
        </SettingsTab>
    );
}

export default wrapTab(CleanSweepTab, "CleanSweep");
