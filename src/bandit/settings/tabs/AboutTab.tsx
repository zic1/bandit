/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { BANDIT_NAME, BANDIT_REPO, BANDIT_SLOGAN, BANDIT_UPSTREAM_REPO, getBanditBuildInfo } from "@bandit/core/brand";
import { BanditHeroBanner } from "@bandit/settings/components/BanditHeroBanner";
import { Button } from "@components/Button";
import { Divider } from "@components/Divider";
import { Heading } from "@components/Heading";
import { GithubIcon, OpenExternalIcon } from "@components/Icons";
import { Paragraph } from "@components/Paragraph";
import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import { Margins } from "@utils/margins";
import { SettingsRouter } from "@webpack/common";

function AboutTab() {
    const info = getBanditBuildInfo();
    const buildDate = new Date(info.buildTimestamp).toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric"
    });

    return (
        <SettingsTab>
            <BanditHeroBanner
                size="featured"
                badge={`v${info.version}`}
                description={`${BANDIT_SLOGAN} ${BANDIT_NAME} is an independent, privacy-focused Discord client with its own native plugin platform, explicit permission disclosures, and local-first storage.`}
            />

            <section className="bandit-section">
                <div className="bandit-about-actions">
                    <Button
                        variant="primary"
                        size="small"
                        className="bandit-btn-with-icon"
                        onClick={() => VencordNative.native.openExternal(`https://github.com/${BANDIT_REPO}`)}
                    >
                        <GithubIcon width={15} height={15} />
                        <span>Bandit on GitHub</span>
                        <OpenExternalIcon width={13} height={13} />
                    </Button>
                    <Button
                        variant="secondary"
                        size="small"
                        className="bandit-btn-with-icon"
                        onClick={() => VencordNative.native.openExternal(`https://github.com/${BANDIT_UPSTREAM_REPO}`)}
                    >
                        <GithubIcon width={15} height={15} />
                        <span>Upstream Vencord</span>
                        <OpenExternalIcon width={13} height={13} />
                    </Button>
                    <Button
                        variant="secondary"
                        size="small"
                        onClick={() => SettingsRouter.openUserSettings("bandit_updates_panel")}
                    >
                        Check Build &amp; Updates
                    </Button>
                </div>
            </section>

            <Divider className="bandit-divider" />

            <section className="bandit-section">
                <Heading tag="h3" className={Margins.bottom8}>Product &amp; Philosophy</Heading>
                <Paragraph className="bandit-prose">
                    Bandit is built around user ownership, transparent privacy controls, and a clean native plugin ecosystem.
                    It sends no Bandit telemetry by default, stores Bandit configuration locally in isolated storage, and requires explicit review before plugins activate sensitive capabilities.
                </Paragraph>
                <Paragraph className="bandit-prose">
                    Under the hood, Bandit builds on the open-source technical foundation created by Vendicated and Vencord contributors, while maintaining its own independent interface, SDK, and plugin platform.
                </Paragraph>
            </section>

            <Divider className="bandit-divider" />

            <section className="bandit-section">
                <Heading tag="h3" className={Margins.bottom8}>Release &amp; Provenance</Heading>
                <dl className="bandit-detail-list">
                    <div className="bandit-detail-row">
                        <dt>Bandit Version</dt>
                        <dd className="bandit-mono">{info.version}</dd>
                    </div>
                    <div className="bandit-detail-row">
                        <dt>Build Provenance</dt>
                        <dd className="bandit-mono">{info.gitHash} · {buildDate} · {info.platform}</dd>
                    </div>
                    <div className="bandit-detail-row">
                        <dt>Upstream Foundation</dt>
                        <dd className="bandit-mono">Vencord {info.upstreamVersion}</dd>
                    </div>
                    <div className="bandit-detail-row">
                        <dt>Repository</dt>
                        <dd className="bandit-mono">github.com/{BANDIT_REPO}</dd>
                    </div>
                    <div className="bandit-detail-row">
                        <dt>Upstream Repository</dt>
                        <dd className="bandit-mono">github.com/{BANDIT_UPSTREAM_REPO}</dd>
                    </div>
                    <div className="bandit-detail-row">
                        <dt>License</dt>
                        <dd>GNU General Public License v3.0 or later (GPL-3.0-or-later)</dd>
                    </div>
                </dl>
                <Paragraph className="bandit-footnote">
                    Looking for runtime diagnostics, storage keys, or plugin reload tools? Open{" "}
                    <a className="bandit-inline-link" onClick={() => SettingsRouter.openUserSettings("bandit_developer_panel")}>
                        Developer Settings
                    </a>.
                </Paragraph>
            </section>
        </SettingsTab>
    );
}

export default wrapTab(AboutTab, "About Bandit");
