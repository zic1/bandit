/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import {
    createCleanSweepController,
    getActiveCleanSweepController,
    setActiveCleanSweepController
} from "@bandit/plugins/cleanSweep/controller";
import { defineBanditPlugin } from "@bandit/sdk";

export default defineBanditPlugin({
    id: "bandit.cleansweep",
    name: "CleanSweep",
    description: "Take control of your Discord message history. Find and remove your own messages with powerful cleanup tools.",
    version: "1.0.0",
    author: "Bandit Team",
    repository: "https://github.com/zic1/bandit",
    minBanditVersion: "0.2.0-alpha.1",
    category: "privacy",
    tags: ["privacy", "messages", "history", "first-party"],
    settingsPagePanelKey: "bandit_cleansweep_panel",

    permissions: [
        {
            permission: "messages.read",
            reason: "Scan selected channels and DMs to locate messages authored by your account."
        },
        {
            permission: "messages.delete.own",
            reason: "Delete only your own confirmed messages sequentially while respecting Discord rate limits."
        },
        {
            permission: "channels.read",
            reason: "List your servers, accessible channels, and DM conversations for cleanup selection."
        },
        {
            permission: "storage.local",
            reason: "Persist recoverable cleanup job progress and content-free job history locally."
        },
        {
            permission: "settings.read",
            reason: "Read your default CleanSweep scan and notification preferences."
        },
        {
            permission: "notifications.create",
            reason: "Notify you when a cleanup job finishes, pauses, or encounters errors."
        }
    ],

    settings: {
        limitationsInfo: {
            type: "info",
            group: "Important Limitations",
            tone: "warning",
            label: "Discord Deletion & Archive Boundaries",
            description: "CleanSweep only deletes messages authored by your own account using individual deletion requests that honor Discord rate limits. Deleting messages cannot remove screenshots, OS notifications, external archives, or Discord-side records."
        },
        maxPagesPerChannel: {
            type: "slider",
            group: "Scan Defaults",
            label: "Maximum History Pages per Channel",
            description: "Each page fetches up to 100 messages. Higher limits scan deeper history but take longer.",
            min: 5,
            max: 100,
            step: 5,
            default: 25
        },
        skipPinnedByDefault: {
            type: "boolean",
            group: "Scan Defaults",
            label: "Exclude Pinned Messages by Default",
            description: "Automatically skip pinned messages during new cleanup scans unless turned off.",
            default: true
        },
        defaultExportFormat: {
            type: "select",
            group: "Export & Notifications",
            label: "Default Local Export Format",
            description: "Format selected by default when exporting messages locally before deletion.",
            default: "json",
            options: [
                { label: "JSON (.json)", value: "json" },
                { label: "CSV (.csv)", value: "csv" },
                { label: "Plain Text (.txt)", value: "txt" }
            ]
        },
        notifyOnComplete: {
            type: "boolean",
            group: "Export & Notifications",
            label: "Notify When Cleanup Finishes",
            description: "Show a local Bandit notification when a CleanSweep job completes or is cancelled.",
            default: true
        }
    },

    async start(ctx) {
        const controller = await createCleanSweepController(ctx);
        setActiveCleanSweepController(controller);

        ctx.onCleanup(async () => {
            if (getActiveCleanSweepController() === controller) {
                setActiveCleanSweepController(null);
            }
            await controller.dispose();
        });

        ctx.logger.info("CleanSweep initialized.");
    },

    stop(ctx) {
        ctx.logger.info("CleanSweep stopped.");
    }
});
