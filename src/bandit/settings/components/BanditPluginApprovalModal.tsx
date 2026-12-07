/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { BanditPluginSnapshot } from "@bandit/api/lifecycle";
import { BanditPluginManager } from "@bandit/api/runtime";
import {
    BANDIT_PERMISSIONS,
    BANDIT_SECURITY_BOUNDARY_NOTE,
    BanditPermissionDeclaration
} from "@bandit/permissions/types";
import { Button } from "@components/Button";
import { Card } from "@components/Card";
import { Flex } from "@components/Flex";
import { Heading } from "@components/Heading";
import { Paragraph } from "@components/Paragraph";
import { Margins } from "@utils/margins";
import { promptToRestart } from "@utils/promptToRestart";
import { Modal, openModal, showToast } from "@webpack/common";

interface ApprovalModalProps {
    plugin: BanditPluginSnapshot;
    missingPermissions: BanditPermissionDeclaration[];
    onClose(): void;
}

function BanditPermissionApprovalContent({ plugin, missingPermissions, onClose }: ApprovalModalProps) {
    const { manifest } = plugin;

    const handleApprove = async () => {
        BanditPluginManager.grantPermissions(
            plugin.id,
            missingPermissions.map(p => p.permission)
        );

        const res = await BanditPluginManager.enable(plugin.id);
        if (!res.ok) {
            showToast({ text: res.error ?? `Failed to enable ${manifest.name}.`, variant: "critical" });
            return;
        }

        onClose();
        showToast({ text: `${manifest.name} enabled with default settings.`, variant: "success" });
        if (res.requiresRestart) {
            promptToRestart("reload");
        }
    };

    return (
        <div className="bandit-modal-body">
            <Card variant="warning" className={Margins.bottom16}>
                <Heading tag="h5" className={Margins.bottom8}>Shared Renderer Disclosure</Heading>
                <Paragraph>{BANDIT_SECURITY_BOUNDARY_NOTE}</Paragraph>
            </Card>

            <Paragraph className="bandit-section-desc">
                Approve the sensitive permissions below to enable <strong>{manifest.name}</strong>. You can revoke any permission or customize settings later from the Plugins page.
            </Paragraph>

            <div className="bandit-permission-list">
                {missingPermissions.map(decl => {
                    const desc = BANDIT_PERMISSIONS[decl.permission];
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
                                <div className="bandit-setting-desc">{decl.reason}</div>
                                <div className="bandit-setting-desc">{desc.enforcementNote}</div>
                            </div>
                        </div>
                    );
                })}
            </div>

            <Flex gap="8px" justifyContent="flex-end" className={Margins.top20}>
                <Button variant="secondary" size="small" onClick={onClose}>
                    Cancel
                </Button>
                <Button variant="primary" size="small" onClick={() => void handleApprove()}>
                    Approve &amp; Enable
                </Button>
            </Flex>
        </div>
    );
}

/**
 * Opens a focused permission approval dialog without opening plugin settings.
 */
export function openBanditPermissionApprovalModal(
    plugin: BanditPluginSnapshot,
    missingPermissions: BanditPermissionDeclaration[]
): void {
    openModal(props => (
        <Modal
            {...props}
            size="md"
            title={
                <div className="bandit-modal-header">
                    <Heading tag="h3">Approve Permissions</Heading>
                </div>
            }
            subtitle={<Paragraph>{plugin.manifest.name} · v{plugin.manifest.version}</Paragraph>}
        >
            <BanditPermissionApprovalContent
                plugin={plugin}
                missingPermissions={missingPermissions}
                onClose={props.onClose}
            />
        </Modal>
    ));
}
