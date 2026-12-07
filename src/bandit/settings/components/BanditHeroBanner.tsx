/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { BANDIT_NAME, BANDIT_SLOGAN } from "@bandit/core/constants";
import bannerPngBase64 from "file://../../../../banner.png?base64";
import type { ReactNode } from "react";

const BANDIT_BANNER_SRC = `data:image/png;base64,${bannerPngBase64}`;

export interface BanditHeroMetaItem {
    label: string;
    value: ReactNode;
}

interface BanditHeroBannerProps {
    description?: string;
    badge?: string;
    meta?: BanditHeroMetaItem[];
    size?: "compact" | "featured";
}

/**
 * Official Bandit hero banner rendering the project's banner.png artwork with restrained metadata.
 */
export function BanditHeroBanner({
    description,
    badge,
    meta,
    size = "compact"
}: BanditHeroBannerProps) {
    const hasFooter = Boolean(description || badge || (meta && meta.length > 0));

    return (
        <div className={`bandit-hero bandit-hero-${size}`}>
            <div className="bandit-hero-media">
                <img
                    src={BANDIT_BANNER_SRC}
                    alt={`${BANDIT_NAME} — ${BANDIT_SLOGAN}`}
                    className="bandit-hero-image"
                    draggable={false}
                />
            </div>

            {hasFooter && (
                <div className="bandit-hero-body">
                    {(description || badge) && (
                        <div className="bandit-hero-intro">
                            {description && <p className="bandit-hero-description">{description}</p>}
                            {badge && <span className="bandit-accent-pill">{badge}</span>}
                        </div>
                    )}

                    {meta && meta.length > 0 && (
                        <div className="bandit-hero-meta">
                            {meta.map(item => (
                                <span key={item.label} className="bandit-hero-meta-item">
                                    <span className="bandit-hero-meta-label">{item.label}</span>
                                    <span className="bandit-hero-meta-value">{item.value}</span>
                                </span>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
