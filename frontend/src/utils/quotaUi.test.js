import assert from "node:assert/strict";
import test from "node:test";
import { formatUsagePercentage, getQuotaNotice } from "./quotaUi.js";

function makeQuota(overrides = {}) {
    return {
        timezone: "Asia/Makassar",
        active_requests: 0,
        window: {
            used_tokens: 0,
            limit_tokens: 40000,
            percentage: 0,
            hours: 5,
            started_at: null,
            reset_at: "2026-12-16T14:30:00+08:00",
            reset_label: "14:30",
            is_exhausted: false,
        },
        daily: {
            used_tokens: 0,
            limit_tokens: 100000,
            percentage: 0,
            reset_at: "2026-12-17T00:00:00+08:00",
            reset_label: "00:00",
            is_exhausted: false,
        },
        monthly: {
            used_cost_idr: 0,
            limit_cost_idr: 30000,
            percentage: 0,
            reset_at: "2027-01-01T00:00:00+08:00",
            reset_label: "1 Januari 2027",
            is_exhausted: false,
        },
        limits: {
            max_input_chars: 2000,
            max_output_tokens: 1500,
            max_messages_per_minute: 5,
        },
        warning_80: false,
        blocked_100: false,
        ...overrides,
    };
}

test("shows the dismissible five-hour warning with backend reset time", () => {
    const notice = getQuotaNotice(
        makeQuota({
            window: {
                ...makeQuota().window,
                percentage: 80,
            },
            warning_80: true,
        }),
    );

    assert.equal(notice.message, "Kamu hampir mencapai batas penggunaan. Direset pukul 14.30.");
    assert.equal(notice.dismissible, true);
    assert.equal(notice.blocked, false);
});

test("shows the daily warning when the daily threshold is reached", () => {
    const notice = getQuotaNotice(
        makeQuota({
            daily: {
                ...makeQuota().daily,
                percentage: 80,
            },
            warning_80: true,
        }),
    );

    assert.equal(notice.message, "Sisa penggunaan hari ini tinggal sedikit.");
    assert.equal(notice.dismissible, false);
});

test("shows the daily warning instead when its reset blocks longer", () => {
    const quota = makeQuota({
        window: {
            ...makeQuota().window,
            percentage: 80,
            reset_at: "2026-12-16T14:30:00+08:00",
        },
        daily: {
            ...makeQuota().daily,
            percentage: 80,
            reset_at: "2026-12-17T00:00:00+08:00",
        },
    });

    assert.equal(getQuotaNotice(quota).kind, "daily-warning");
});

test("shows the five-hour exhausted message and reset time", () => {
    const quota = makeQuota({
        window: {
            ...makeQuota().window,
            percentage: 100,
            is_exhausted: true,
        },
        blocked_100: true,
    });

    assert.equal(
        getQuotaNotice(quota).message,
        "Batas penggunaan tercapai. Kamu bisa lanjut lagi pukul 14.30.",
    );
});

test("prioritizes the exhaustion with the latest reset time", () => {
    const quota = makeQuota({
        window: {
            ...makeQuota().window,
            percentage: 100,
            is_exhausted: true,
        },
        daily: {
            ...makeQuota().daily,
            percentage: 100,
            is_exhausted: true,
        },
        blocked_100: true,
    });

    assert.equal(
        getQuotaNotice(quota).message,
        "Batas harian tercapai. Kamu bisa lanjut lagi besok pukul 00.00.",
    );

    quota.monthly.is_exhausted = true;
    assert.equal(
        getQuotaNotice(quota).message,
        "Batas bulan ini tercapai. Bisa dipakai lagi tanggal 1 Januari 2027.",
    );
});

test("uses a less-than-one display for positive percentages below one", () => {
    assert.equal(formatUsagePercentage(0), "0%");
    assert.equal(formatUsagePercentage(0.7), "<1%");
    assert.equal(formatUsagePercentage(1), "1%");
    assert.equal(formatUsagePercentage(2.4), "2%");
});
