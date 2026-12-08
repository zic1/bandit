/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { MessageExportFormat } from "@bandit/services/exportService";
import { Button } from "@components/Button";
import { Card } from "@components/Card";
import { Flex } from "@components/Flex";
import { FormSwitch } from "@components/FormSwitch";
import { Heading } from "@components/Heading";
import { Paragraph } from "@components/Paragraph";
import { Margins } from "@utils/margins";
import { Modal, openModal, useState } from "@webpack/common";

export interface CleanSweepConfirmParams {
    jobName: string;
    messageCount: number;
    locations: string[];
    dateRangeLabel: string;
    exportedFormat: MessageExportFormat | null;
    onConfirm(): Promise<void>;
}

function CleanSweepConfirmContent({
    jobName,
    messageCount,
    locations,
    dateRangeLabel,
    exportedFormat,
    onConfirm,
    onClose
}: CleanSweepConfirmParams & { onClose(): void; }) {
    const [acknowledged, setAcknowledged] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    const handleConfirm = async () => {
        if (!acknowledged || submitting) return;
        setSubmitting(true);
        try {
            await onConfirm();
            onClose();
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="bandit-modal-body">
            <Card variant="danger" className={Margins.bottom16}>
                <Heading tag="h5" className={Margins.bottom8}>Irreversible Action</Heading>
                <Paragraph>
                    Deleted messages cannot be restored on Discord. Requesting deletion removes your messages from Discord&apos;s servers,
                    but it cannot erase screenshots, OS notifications, external logs, or copies already seen by others.
                </Paragraph>
            </Card>

            <dl className="bandit-detail-list">
                <div className="bandit-detail-row">
                    <dt>Cleanup Job</dt>
                    <dd>{jobName}</dd>
                </div>
                <div className="bandit-detail-row">
                    <dt>Messages Scheduled</dt>
                    <dd><strong>{messageCount}</strong> own message(s)</dd>
                </div>
                <div className="bandit-detail-row">
                    <dt>Locations Affected</dt>
                    <dd>{locations.length} ({locations.slice(0, 5).join(", ")}{locations.length > 5 ? `, +${locations.length - 5} more` : ""})</dd>
                </div>
                <div className="bandit-detail-row">
                    <dt>Date Range</dt>
                    <dd>{dateRangeLabel}</dd>
                </div>
                <div className="bandit-detail-row">
                    <dt>Local Export</dt>
                    <dd>
                        {exportedFormat
                            ? `Exported locally as ${exportedFormat.toUpperCase()} (archive only; cannot restore)`
                            : "No local export created for this selection"}
                    </dd>
                </div>
            </dl>

            <div className={Margins.top16}>
                <FormSwitch
                    className="bandit-form-switch"
                    title="I confirm permanent deletion"
                    description={`Permanently queue deletion for ${messageCount} message(s) authored by my account.`}
                    value={acknowledged}
                    hideBorder
                    onChange={setAcknowledged}
                />
            </div>

            <Flex gap="8px" justifyContent="flex-end" className={Margins.top20}>
                <Button variant="secondary" size="small" onClick={onClose} disabled={submitting}>
                    Cancel
                </Button>
                <Button
                    variant="dangerPrimary"
                    size="small"
                    disabled={!acknowledged || submitting}
                    onClick={() => void handleConfirm()}
                >
                    {submitting ? "Starting..." : `Delete ${messageCount} Message${messageCount === 1 ? "" : "s"}`}
                </Button>
            </Flex>
        </div>
    );
}

/**
 * Opens an explicit, irreversible confirmation dialog before CleanSweep starts deleting messages.
 */
export function openCleanSweepConfirmModal(params: CleanSweepConfirmParams): void {
    openModal(props => (
        <Modal
            {...props}
            size="md"
            title={
                <div className="bandit-modal-header">
                    <Heading tag="h3">Confirm Message Deletion</Heading>
                </div>
            }
            subtitle={<Paragraph>Review this cleanup summary carefully before proceeding.</Paragraph>}
        >
            <CleanSweepConfirmContent {...params} onClose={props.onClose} />
        </Modal>
    ));
}
