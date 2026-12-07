/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useSettings } from "@api/Settings";
import { Divider } from "@components/Divider";
import { FormSwitch } from "@components/FormSwitch";
import { Heading } from "@components/Heading";
import { Paragraph } from "@components/Paragraph";
import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import { IS_WINDOWS } from "@utils/constants";
import { Margins } from "@utils/margins";
import { promptToRestart } from "@utils/promptToRestart";

const KEYBIND_PATHS: Array<"winCtrlQ"> = ["winCtrlQ"];

function KeybindsTab() {
    const settings = useSettings(KEYBIND_PATHS);

    return (
        <SettingsTab>
            <Paragraph className="bandit-section-desc">
                Manage Bandit client keyboard shortcuts. Discord&apos;s built-in voice and navigation bindings remain under Discord&apos;s Keybinds settings.
            </Paragraph>

            {!IS_WEB && IS_WINDOWS && (
                <>
                    <section className="bandit-section">
                        <Heading tag="h3" className={Margins.bottom8}>Window Shortcuts</Heading>
                        <div className="bandit-switch-list">
                            <FormSwitch
                                className="bandit-form-switch"
                                title="Close Client with Ctrl+Q"
                                description="Register Ctrl+Q as a shortcut to close Discord on Windows as an alternative to Alt+F4."
                                value={settings.winCtrlQ}
                                hideBorder
                                onChange={value => {
                                    settings.winCtrlQ = value;
                                    promptToRestart("relaunch");
                                }}
                            />
                        </div>
                    </section>
                    <Divider className="bandit-divider" />
                </>
            )}

            <section className="bandit-section">
                <Heading tag="h3" className={Margins.bottom8}>Custom Bandit Keybinds</Heading>
                <Paragraph className="bandit-prose">
                    Configurable keyboard bindings for Bandit commands and native plugins are planned for an upcoming release.
                </Paragraph>
            </section>
        </SettingsTab>
    );
}

export default wrapTab(KeybindsTab, "Keybinds");
