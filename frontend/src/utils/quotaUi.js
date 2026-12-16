function clockLabel(label) {
    return String(label ?? "").replace(":", ".");
}

function resetTimestamp(resetAt) {
    const timestamp = Date.parse(resetAt ?? "");
    return Number.isNaN(timestamp) ? 0 : timestamp;
}

function makeNotice(kind, message, resetAt, blocked, dismissible = false) {
    return {
        kind,
        message,
        resetAt,
        blocked,
        dismissible,
        key: `${kind}:${resetAt ?? ""}`,
    };
}

function longestReset(notices) {
    if (notices.length === 0) return null;
    return notices.reduce((longest, candidate) =>
        resetTimestamp(candidate.resetAt) > resetTimestamp(longest.resetAt) ? candidate : longest,
    );
}

/**
 * @param {import("../services/chat").AiQuotaStatus | null} quota
 */
export function getQuotaNotice(quota) {
    if (!quota) return null;

    const exhausted = [];
    if (quota.monthly.is_exhausted) {
        exhausted.push(
            makeNotice(
                "monthly-exhausted",
                `Batas bulan ini tercapai. Bisa dipakai lagi tanggal ${quota.monthly.reset_label}.`,
                quota.monthly.reset_at,
                true,
            ),
        );
    }
    if (quota.daily.is_exhausted) {
        exhausted.push(
            makeNotice(
                "daily-exhausted",
                `Batas harian tercapai. Kamu bisa lanjut lagi besok pukul ${clockLabel(quota.daily.reset_label)}.`,
                quota.daily.reset_at,
                true,
            ),
        );
    }
    if (quota.window.is_exhausted) {
        exhausted.push(
            makeNotice(
                "window-exhausted",
                `Batas penggunaan tercapai. Kamu bisa lanjut lagi pukul ${clockLabel(quota.window.reset_label)}.`,
                quota.window.reset_at,
                true,
            ),
        );
    }

    if (quota.blocked_100 && exhausted.length > 0) {
        return longestReset(exhausted);
    }

    const warnings = [];
    if (quota.window.percentage >= 80) {
        warnings.push(
            makeNotice(
                "window-warning",
                `Kamu hampir mencapai batas penggunaan. Direset pukul ${clockLabel(quota.window.reset_label)}.`,
                quota.window.reset_at,
                false,
                true,
            ),
        );
    }
    if (quota.daily.percentage >= 80) {
        warnings.push(
            makeNotice(
                "daily-warning",
                "Sisa penggunaan hari ini tinggal sedikit.",
                quota.daily.reset_at,
                false,
            ),
        );
    }

    return longestReset(warnings);
}

export function formatUsagePercentage(percentage) {
    if (percentage > 0 && percentage < 1) return "<1%";
    return `${Math.round(percentage)}%`;
}
