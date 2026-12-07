/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { openNotificationLogModal } from "@api/Notifications/notificationLog";
import { useSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { Divider } from "@components/Divider";
import { ErrorCard } from "@components/ErrorCard";
import { Heading } from "@components/Heading";
import { Paragraph } from "@components/Paragraph";
import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import { Margins } from "@utils/margins";
import { identity } from "@utils/misc";
import { Select, Slider } from "@webpack/common";

const NOTIFICATION_PATHS: Array<"notifications.*"> = ["notifications.*"];

function NotificationsTab() {
    const { notifications } = useSettings(NOTIFICATION_PATHS);

    return (
        <SettingsTab>
            <Paragraph className="bandit-section-desc">
                Configure notifications created by Bandit and native plugins. Discord&apos;s own message notifications remain in Discord&apos;s Notifications settings.
            </Paragraph>

            {notifications.useNative !== "never" && Notification?.permission === "denied" && (
                <ErrorCard style={{ padding: "1em" }} className={Margins.bottom20}>
                    <Heading tag="h4" className={Margins.bottom8}>Desktop Notification Permission Denied</Heading>
                    <Paragraph>Desktop notifications are currently blocked by your OS or browser permissions.</Paragraph>
                </ErrorCard>
            )}

            <section className="bandit-section">
                <Heading tag="h3" className={Margins.bottom16}>Delivery &amp; Placement</Heading>

                <div className="bandit-setting-group">
                    <div className="bandit-setting-field">
                        <div className="bandit-setting-label">Notification Style</div>
                        <div className="bandit-setting-desc">Choose between native desktop notifications and in-client Bandit toasts.</div>
                        <Select
                            placeholder="Notification Style"
                            options={[
                                { label: "Use Desktop notifications when unfocused", value: "not-focused", default: true },
                                { label: "Always use Desktop notifications", value: "always" },
                                { label: "Always use in-app notifications", value: "never" }
                            ] satisfies Array<{ value: typeof notifications["useNative"]; } & Record<string, any>>}
                            closeOnSelect={true}
                            select={v => {
                                notifications.useNative = v;
                            }}
                            isSelected={v => v === notifications.useNative}
                            serialize={identity}
                        />
                    </div>

                    <div className="bandit-setting-field">
                        <div className="bandit-setting-label">Notification Position</div>
                        <div className="bandit-setting-desc">Screen corner used for in-client notifications.</div>
                        <Select
                            isDisabled={notifications.useNative === "always"}
                            placeholder="Notification Position"
                            options={[
                                { label: "Bottom Right", value: "bottom-right", default: true },
                                { label: "Top Right", value: "top-right" }
                            ] satisfies Array<{ value: typeof notifications["position"]; } & Record<string, any>>}
                            select={v => {
                                notifications.position = v;
                            }}
                            isSelected={v => v === notifications.position}
                            serialize={identity}
                        />
                    </div>
                </div>
            </section>

            <Divider className="bandit-divider" />

            <section className="bandit-section">
                <Heading tag="h3" className={Margins.bottom16}>Timing &amp; Retention</Heading>

                <div className="bandit-setting-group">
                    <div className="bandit-setting-field bandit-slider-field">
                        <div className="bandit-setting-label">Notification Timeout</div>
                        <div className="bandit-setting-desc">Set to 0s to keep notifications open until manually dismissed.</div>
                        <Slider
                            disabled={notifications.useNative === "always"}
                            markers={[0, 1000, 2500, 5000, 10_000, 20_000]}
                            minValue={0}
                            maxValue={20_000}
                            initialValue={notifications.timeout}
                            onValueChange={v => {
                                notifications.timeout = v;
                            }}
                            onValueRender={v => (v / 1000).toFixed(2) + "s"}
                            onMarkerRender={v => (v / 1000) + "s"}
                            stickToMarkers={false}
                        />
                    </div>

                    <div className="bandit-setting-field bandit-slider-field">
                        <div className="bandit-setting-label">Notification Log Limit</div>
                        <div className="bandit-setting-desc">
                            Maximum number of notifications retained locally. Set to 0 to disable logging or ∞ to keep all.
                        </div>
                        <Slider
                            markers={[0, 25, 50, 75, 100, 200]}
                            minValue={0}
                            maxValue={200}
                            stickToMarkers={true}
                            initialValue={notifications.logLimit}
                            onValueChange={v => {
                                notifications.logLimit = v;
                            }}
                            onValueRender={v => v === 200 ? "∞" : v}
                            onMarkerRender={v => v === 200 ? "∞" : v}
                        />
                    </div>
                </div>
            </section>

            <Divider className="bandit-divider" />

            <section className="bandit-section">
                <Heading tag="h3" className={Margins.bottom8}>Notification History</Heading>
                <Paragraph className="bandit-section-desc">
                    Review recent local Bandit notifications recorded during your sessions.
                </Paragraph>
                <Button variant="secondary" size="small" onClick={openNotificationLogModal}>
                    View Notification Log
                </Button>
            </section>
        </SettingsTab>
    );
}

export default wrapTab(NotificationsTab, "Bandit Notifications");
