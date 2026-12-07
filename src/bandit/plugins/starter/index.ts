/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { BanditPluginContext, defineBanditPlugin } from "@bandit/sdk";

export default defineBanditPlugin({
    id: "bandit.starter",
    name: "Starter Example",
    description: "Reference native Bandit plugin demonstrating manifests, permissions, grouped settings, namespaced storage, and lifecycle cleanup.",
    version: "1.0.0",
    author: "Bandit Contributors",
    repository: "https://github.com/zic1/bandit",
    minBanditVersion: "0.2.0-alpha.1",
    category: "developer",
    tags: ["example", "sdk", "template"],

    permissions: [
        {
            permission: "storage.local",
            reason: "Persist a local activation counter inside this plugin's isolated namespace."
        },
        {
            permission: "notifications.create",
            reason: "Display a test notification when triggered from plugin settings."
        },
        {
            permission: "settings.read",
            reason: "Read the configured greeting and verbosity preferences."
        }
    ],

    settings: {
        overview: {
            type: "info",
            group: "Overview",
            label: "Starter Template",
            description: "Use this plugin as a reference when building native Bandit plugins. It makes zero external network requests."
        },
        greeting: {
            type: "string",
            group: "Behavior",
            label: "Greeting Message",
            description: "Text included when sending a test notification.",
            placeholder: "Hello from Bandit!",
            default: "Hello from Bandit!"
        },
        notifyOnStart: {
            type: "boolean",
            group: "Behavior",
            label: "Notify on Startup",
            description: "Show an in-client Bandit notification whenever this plugin starts.",
            default: false
        },
        logMode: {
            type: "select",
            group: "Behavior",
            label: "Log Detail",
            description: "Controls how much local diagnostic output this plugin prints to the console.",
            default: "normal",
            options: [
                { label: "Quiet", value: "quiet" },
                { label: "Normal", value: "normal" },
                { label: "Verbose", value: "verbose" }
            ]
        },
        heartbeatSeconds: {
            type: "slider",
            group: "Behavior",
            label: "Sample Interval",
            description: "Demonstrates slider settings in Bandit's native plugin settings modal.",
            min: 5,
            max: 60,
            step: 5,
            default: 30,
            unit: "s"
        },
        sendTestNotification: {
            type: "button",
            group: "Actions",
            label: "Test Notification",
            description: "Sends an immediate local Bandit notification using your greeting and stored start count.",
            buttonLabel: "Send Test Notification",
            variant: "primary",
            async onClick(rawContext) {
                const ctx = rawContext as BanditPluginContext;
                const count = (await ctx.storage.get<number>("startCount")) ?? 0;
                const greeting = ctx.settings.get<string>("greeting") || "Hello from Bandit!";

                ctx.notifications.show({
                    title: "Bandit Starter Plugin",
                    body: `${greeting} (started ${count} time${count === 1 ? "" : "s"})`
                });
            }
        }
    },

    async start(ctx) {
        await ctx.storage.migrate(1, async (_from, storage) => {
            const existing = await storage.get<number>("startCount");
            if (typeof existing !== "number") {
                await storage.set("startCount", 0);
            }
        });

        const previous = (await ctx.storage.get<number>("startCount")) ?? 0;
        const nextCount = previous + 1;
        await ctx.storage.set("startCount", nextCount);

        const logMode = ctx.settings.get<string>("logMode") ?? "normal";
        if (logMode !== "quiet") {
            ctx.logger.info(`Started (activation #${nextCount})`);
        }

        if (ctx.settings.get<boolean>("notifyOnStart")) {
            const greeting = ctx.settings.get<string>("greeting") || "Hello from Bandit!";
            ctx.notifications.show({
                title: "Bandit Starter Plugin",
                body: greeting
            });
        }

        ctx.onCleanup(() => {
            if (logMode === "verbose") {
                ctx.logger.debug("Cleanup hook executed.");
            }
        });
    },

    stop(ctx) {
        ctx.logger.info("Stopped.");
    }
});
