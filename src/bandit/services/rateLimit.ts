/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Bandit contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export interface RateLimitDecision {
    shouldRetry: boolean;
    delayMs: number;
    reason: string;
}

/**
 * Extracts Discord's actual retry-after duration (in milliseconds) from an HTTP 429 error or response.
 */
export function parseRetryAfterMs(errOrRes: any): number | undefined {
    const bodySeconds = Number(errOrRes?.body?.retry_after ?? errOrRes?.retry_after);
    if (Number.isFinite(bodySeconds) && bodySeconds > 0) {
        return Math.ceil(bodySeconds * 1000);
    }

    const headerRaw =
        errOrRes?.headers?.["retry-after"] ??
        errOrRes?.headers?.["Retry-After"] ??
        errOrRes?.headers?.["x-ratelimit-reset-after"] ??
        errOrRes?.headers?.["X-RateLimit-Reset-After"];

    if (headerRaw !== undefined) {
        const parsed = Number(headerRaw);
        if (Number.isFinite(parsed) && parsed > 0) {
            // Discord sends retry-after in seconds (possibly fractional)
            return Math.ceil(parsed * 1000);
        }
    }

    return undefined;
}

/**
 * Computes bounded retry decisions based on Discord's actual HTTP status and retry_after signal.
 */
export function evaluateRequestRetry(params: {
    status?: number;
    retryAfterMs?: number;
    attempt: number;
    maxRateLimitAttempts?: number;
    maxTransientAttempts?: number;
}): RateLimitDecision {
    const {
        status,
        retryAfterMs,
        attempt,
        maxRateLimitAttempts = 5,
        maxTransientAttempts = 3
    } = params;

    if (status === 429) {
        if (attempt >= maxRateLimitAttempts) {
            return {
                shouldRetry: false,
                delayMs: 0,
                reason: `Exceeded maximum rate-limit retries (${maxRateLimitAttempts}).`
            };
        }

        // Respect Discord's reported retry_after with a small safety buffer; never hardcode an aggressive pace
        const baseMs = retryAfterMs && retryAfterMs > 0 ? retryAfterMs : 2_000 * attempt;
        return {
            shouldRetry: true,
            delayMs: baseMs + 250,
            reason: `Rate limited by Discord (HTTP 429); waiting ${Math.ceil((baseMs + 250) / 1000)}s.`
        };
    }

    // Permanent client errors (400, 401, 403, 404) should never be retried
    if (status !== undefined && status >= 400 && status < 500) {
        return {
            shouldRetry: false,
            delayMs: 0,
            reason: `Permanent HTTP ${status} response.`
        };
    }

    // Transient network or 5xx errors get bounded exponential backoff
    if (attempt >= maxTransientAttempts) {
        return {
            shouldRetry: false,
            delayMs: 0,
            reason: `Exceeded maximum retry attempts (${maxTransientAttempts}).`
        };
    }

    const backoffMs = Math.min(15_000, 1_500 * Math.pow(2, Math.max(0, attempt - 1)));
    return {
        shouldRetry: true,
        delayMs: backoffMs,
        reason: `Transient error${status ? ` (HTTP ${status})` : ""}; retrying in ${Math.ceil(backoffMs / 1000)}s.`
    };
}

/**
 * Abortable delay helper used by scanners and deletion queues.
 */
export function sleepAbortable(ms: number, signal?: AbortSignal): Promise<boolean> {
    if (ms <= 0) return Promise.resolve(!signal?.aborted);
    if (signal?.aborted) return Promise.resolve(false);

    return new Promise(resolve => {
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve(true);
        }, ms);

        const onAbort = () => {
            clearTimeout(timer);
            resolve(false);
        };

        signal?.addEventListener("abort", onAbort, { once: true });
    });
}
