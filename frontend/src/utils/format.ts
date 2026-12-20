export const CATEGORIES = ["Kopi", "Minuman", "Makanan", "Snack", "Dessert"] as const;

export const CATEGORY_LABEL: Record<string, string> = {
    Kopi: "Kopi",
    Minuman: "Minuman",
    Makanan: "Makanan",
    Snack: "Camilan",
    Dessert: "Dessert",
};

export const MONTH_NAMES = [
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
];

export const CHART_COLORS = [
    "#a1b9e8",
    "#6ee7d0",
    "#000000",
    "#7bb8ff",
    "#b79bec",
    "#6dd68a",
    "#a39bf0",
    "#96e3d3",
];

export function formatRupiah(value: number | null | undefined): string {
    const number = Number(value ?? 0);
    return `Rp${number.toLocaleString("id-ID")}`;
}

export function formatDate(value?: string | null): string {
    if (!value) return "-";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "-";
    return date.toLocaleDateString("id-ID", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
    });
}

export function formatNumber(value: number | null | undefined): string {
    return Number(value ?? 0).toLocaleString("id-ID");
}

export function formatGrowth(value: number | null | undefined): string {
    if (value === null || value === undefined || Number.isNaN(value)) return "—";
    const sign = value >= 0 ? "+" : "";
    return `${sign}${value.toFixed(2)}%`;
}

export function categoryLabel(category: string): string {
    return CATEGORY_LABEL[category] ?? category;
}

export function monthLabel(period: string): string {
    const month = Number(period.split("-")[1]);
    return MONTH_NAMES[month - 1] ?? period;
}

export function todayISO(): string {
    return new Date().toISOString().slice(0, 10);
}

export function startOfYearISO(year = new Date().getFullYear()): string {
    return `${year}-01-01`;
}
