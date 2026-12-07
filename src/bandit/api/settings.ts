/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export interface BanditSettingCommon {
    label: string;
    description?: string;
    group?: string;
    disabled?: boolean;
}

export interface BanditBooleanSetting extends BanditSettingCommon {
    type: "boolean";
    default: boolean;
}

export interface BanditStringSetting extends BanditSettingCommon {
    type: "string";
    default: string;
    placeholder?: string;
    multiline?: boolean;
}

export interface BanditNumberSetting extends BanditSettingCommon {
    type: "number";
    default: number;
    min?: number;
    max?: number;
    step?: number;
    placeholder?: string;
}

export interface BanditSelectOption {
    label: string;
    value: string | number;
}

export interface BanditSelectSetting extends BanditSettingCommon {
    type: "select";
    default: string | number;
    options: readonly BanditSelectOption[];
}

export interface BanditSliderSetting extends BanditSettingCommon {
    type: "slider";
    default: number;
    min: number;
    max: number;
    step?: number;
    markers?: readonly number[];
    stickToMarkers?: boolean;
    unit?: string;
}

export interface BanditButtonSetting extends BanditSettingCommon {
    type: "button";
    buttonLabel: string;
    variant?: "primary" | "secondary" | "danger";
    onClick(context: unknown): void | Promise<void>;
}

export interface BanditInfoSetting extends BanditSettingCommon {
    type: "info";
    tone?: "neutral" | "warning";
}

export type BanditSettingDefinition =
    | BanditBooleanSetting
    | BanditStringSetting
    | BanditNumberSetting
    | BanditSelectSetting
    | BanditSliderSetting
    | BanditButtonSetting
    | BanditInfoSetting;

export type BanditPluginSettingsSchema = Record<string, BanditSettingDefinition>;

/**
 * Builds a default settings record from a Bandit plugin settings schema.
 */
export function getDefaultPluginSettings(schema?: BanditPluginSettingsSchema): Record<string, unknown> {
    if (!schema) return {};

    const defaults: Record<string, unknown> = {};
    for (const [key, def] of Object.entries(schema)) {
        if ("default" in def) {
            defaults[key] = def.default;
        }
    }

    return defaults;
}

/**
 * Merges persisted values with schema defaults, dropping unknown keys.
 */
export function resolvePluginSettings(
    schema: BanditPluginSettingsSchema | undefined,
    persisted: Record<string, unknown> | undefined
): Record<string, unknown> {
    const defaults = getDefaultPluginSettings(schema);
    if (!schema || !persisted) return defaults;

    const resolved: Record<string, unknown> = { ...defaults };
    for (const [key, def] of Object.entries(schema)) {
        if (!("default" in def)) continue;
        if (!Object.hasOwn(persisted, key)) continue;

        const raw = persisted[key];
        if (def.type === "boolean" && typeof raw === "boolean") {
            resolved[key] = raw;
        } else if (def.type === "string" && typeof raw === "string") {
            resolved[key] = raw;
        } else if ((def.type === "number" || def.type === "slider") && typeof raw === "number" && Number.isFinite(raw)) {
            const min = def.min ?? -Infinity;
            const max = def.max ?? Infinity;
            resolved[key] = Math.min(max, Math.max(min, raw));
        } else if (def.type === "select" && def.options.some(opt => opt.value === raw)) {
            resolved[key] = raw;
        }
    }

    return resolved;
}

/**
 * Groups setting entries by their declared group name for native settings rendering.
 */
export function groupPluginSettings(
    schema: BanditPluginSettingsSchema
): Array<{ group: string; entries: Array<[string, BanditSettingDefinition]>; }> {
    const map = new Map<string, Array<[string, BanditSettingDefinition]>>();

    for (const entry of Object.entries(schema)) {
        const group = entry[1].group?.trim() || "General";
        const list = map.get(group) ?? [];
        list.push(entry);
        map.set(group, list);
    }

    return Array.from(map.entries(), ([group, entries]) => ({ group, entries }));
}
