import { api } from "./api";
import type {
    AnomaliesResponse,
    BestSellingResponse,
    CategorySalesResponse,
    CompareResponse,
    PeakHoursResponse,
    SalesSummary,
    TrendResponse,
} from "./types";

export type DateRange = { start_date: string; end_date: string };

export async function getSummary(range: DateRange): Promise<SalesSummary> {
    const { data } = await api.get<SalesSummary>("/v1/analytics/summary", { params: range });
    return data;
}

export async function getBestSelling(range: DateRange & { limit?: number }): Promise<BestSellingResponse> {
    const { data } = await api.get<BestSellingResponse>("/v1/analytics/best-selling", { params: range });
    return data;
}

export async function getLowMargin(
    range: DateRange & { threshold?: number },
): Promise<{ data: unknown[] }> {
    const { data } = await api.get("/v1/analytics/low-margin", { params: range });
    return data;
}

export async function getSalesByCategory(range: DateRange): Promise<CategorySalesResponse> {
    const { data } = await api.get<CategorySalesResponse>("/v1/analytics/sales-by-category", { params: range });
    return data;
}

export async function getTrend(
    range: DateRange & { interval?: "daily" | "weekly" | "monthly"; product_id?: string; category?: string },
): Promise<TrendResponse> {
    const { data } = await api.get<TrendResponse>("/v1/analytics/trend", { params: range });
    return data;
}

export async function getPeakHours(range: DateRange): Promise<PeakHoursResponse> {
    const { data } = await api.get<PeakHoursResponse>("/v1/analytics/peak-hours", { params: range });
    return data;
}

export async function comparePeriods(params: {
    period1_start: string;
    period1_end: string;
    period2_start: string;
    period2_end: string;
}): Promise<CompareResponse> {
    const { data } = await api.get<CompareResponse>("/v1/analytics/compare", { params });
    return data;
}

export async function getAnomalies(): Promise<AnomaliesResponse> {
    const { data } = await api.get<AnomaliesResponse>("/v1/analytics/anomalies");
    return data;
}
