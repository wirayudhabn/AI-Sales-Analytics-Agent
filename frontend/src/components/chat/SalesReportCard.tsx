import { useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import {
    Bar,
    BarChart,
    Cell,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from "recharts";
import type { SalesReportPayload, SalesReportProductRow } from "../../services/chat";
import { formatNumber, formatRupiah } from "../../utils/format";
import { CardContent, CardHeader, CardTitle } from "../ui/card";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "../ui/table";
import { IrisBadge, IrisButton, IrisCard } from "./IrisChatUi";
import MarkdownRenderer from "./MarkdownRenderer";

type SortKey = "rank" | "product_name" | "total_qty" | "total_revenue" | "revenue_share_percentage";
type SortDir = "asc" | "desc";

type ParsedNarrative = {
    summary: string;
    insights: string;
    actions: string;
    fallback: string;
};

const BAR_COLORS = [
    "var(--color-iris-chart-1)",
    "var(--color-iris-chart-2)",
    "var(--color-iris-chart-3)",
    "var(--color-iris-chart-4)",
    "var(--color-iris-chart-5)",
];

function parseReportNarrative(raw: string): ParsedNarrative {
    const text = raw.trim();
    if (!text) {
        return { summary: "", insights: "", actions: "", fallback: "" };
    }

    const extractSection = (headingPattern: RegExp): string => {
        const match = text.match(headingPattern);
        if (!match || match.index === undefined) return "";
        const start = match.index + match[0].length;
        const rest = text.slice(start);
        const nextHeading = rest.search(/\n#{2,3}\s+/);
        return (nextHeading === -1 ? rest : rest.slice(0, nextHeading)).trim();
    };

    const summary = extractSection(/(?:^|\n)#{2,3}\s*Kesimpulan\s*\n?/i);
    const insights = extractSection(/(?:^|\n)#{2,3}\s*Insight\s*\n?/i);
    const actions = extractSection(/(?:^|\n)#{2,3}\s*Saran Tindakan\s*\n?/i);

    if (!summary && !insights && !actions) {
        return { summary: "", insights: "", actions: "", fallback: text };
    }

    return { summary, insights, actions, fallback: "" };
}

export function exportSalesReportCsv(report: SalesReportPayload): void {
    const escapeCell = (val: string | number): string => {
        const str = String(val);
        if (/[",\n]/.test(str)) {
            return `"${str.replace(/"/g, '""')}"`;
        }
        return str;
    };

    const headers = [
        "Peringkat",
        "Kode Produk",
        "Nama Produk",
        "Kategori",
        "Item Terjual",
        "Omzet (Rp)",
        "Kontribusi Omzet (%)",
    ];

    const rows = report.table_rows.map((row) => [
        row.rank,
        row.product_code ?? "-",
        row.product_name,
        row.category,
        row.total_qty,
        row.total_revenue,
        row.revenue_share_percentage,
    ]);

    const footer = [
        "",
        "",
        report.table_summary.scope_label,
        "",
        report.table_summary.listed_qty_sum,
        report.table_summary.listed_revenue_sum,
        "",
    ];

    const csvLines = [
        `# ${report.title} (${report.period.label}) - Diambil ${report.fetched_at_label}`,
        headers.map(escapeCell).join(","),
        ...rows.map((r) => r.map(escapeCell).join(",")),
        footer.map(escapeCell).join(","),
    ];

    const blob = new Blob(["\uFEFF" + csvLines.join("\n")], {
        type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `laporan-penjualan-${report.period.start_date}-${report.period.end_date}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

function ComparisonBadge({ percentage, label }: { percentage: number; label: string }) {
    const isPositive = percentage > 0;
    const isNegative = percentage < 0;
    const sign = isPositive ? "+" : "";
    return (
        <IrisBadge
            tone={isPositive ? "success" : isNegative ? "danger" : "neutral"}
            className="mt-2 w-fit"
        >
            <Icon
                icon={
                    isPositive
                        ? "lucide:trending-up"
                        : isNegative
                          ? "lucide:trending-down"
                          : "lucide:minus"
                }
                width={16}
                height={16}
                aria-hidden="true"
            />
            <span>
                {sign}
                {percentage.toFixed(1)}% dibandingkan {label}
            </span>
        </IrisBadge>
    );
}

type SalesReportCardProps = {
    report: SalesReportPayload;
    narrative: string;
    isStreaming?: boolean;
    onFollowUp?: (prompt: string) => void;
    disableFollowUp?: boolean;
};

const SalesReportCard = ({
    report,
    narrative,
    isStreaming = false,
    onFollowUp,
    disableFollowUp = false,
}: SalesReportCardProps) => {
    const [sortKey, setSortKey] = useState<SortKey>("rank");
    const [sortDir, setSortDir] = useState<SortDir>("asc");

    const parsed = useMemo(() => parseReportNarrative(narrative), [narrative]);

    const sortedRows = useMemo(() => {
        const copy = [...report.table_rows];
        copy.sort((a: SalesReportProductRow, b: SalesReportProductRow) => {
            let cmp = 0;
            if (sortKey === "product_name") {
                cmp = a.product_name.localeCompare(b.product_name, "id");
            } else {
                cmp = a[sortKey] - b[sortKey];
            }
            return sortDir === "asc" ? cmp : -cmp;
        });
        return copy;
    }, [report.table_rows, sortKey, sortDir]);

    const handleSort = (key: SortKey) => {
        if (sortKey === key) {
            setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
        } else {
            setSortKey(key);
            setSortDir(key === "rank" || key === "product_name" ? "asc" : "desc");
        }
    };

    const chartData = useMemo(
        () =>
            report.top_products.map((item) => ({
                name:
                    item.product_name.length > 20
                        ? `${item.product_name.slice(0, 19)}…`
                        : item.product_name,
                fullName: item.product_name,
                total_qty: item.total_qty,
                total_revenue: item.total_revenue,
            })),
        [report.top_products],
    );

    const renderSortIcon = (key: SortKey) => {
        if (sortKey !== key) {
            return (
                <Icon
                    icon="lucide:arrow-up-down"
                    width={16}
                    height={16}
                    className="text-iris-subtle"
                />
            );
        }
        return (
            <Icon
                icon={sortDir === "asc" ? "lucide:arrow-up" : "lucide:arrow-down"}
                width={16}
                height={16}
                className="text-iris-primary"
            />
        );
    };

    return (
        <div className="w-full space-y-4">
            {/* 1. Judul, periode, dan jam data diambil */}
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-iris-border pb-4">
                <div>
                    <h2 className="text-base font-bold text-iris-foreground-strong sm:text-lg">{report.title}</h2>
                    <p className="mt-1 text-xs text-iris-muted">
                        Periode: {report.period.label}
                    </p>
                </div>
                <IrisBadge tone="neutral" className="shrink-0">
                    <Icon icon="lucide:clock" width={16} height={16} aria-hidden="true" />
                    <span>Diambil {report.fetched_at_label}</span>
                </IrisBadge>
            </div>

            {/* 2. Kesimpulan 1-2 kalimat */}
            {parsed.summary ? (
                <div className="rounded-lg border border-iris-primary-border bg-iris-primary-subtle px-4 py-3 text-[15px] text-iris-foreground">
                    <MarkdownRenderer content={parsed.summary} />
                </div>
            ) : parsed.fallback ? (
                <div className="text-[15px] text-iris-foreground">
                    <MarkdownRenderer content={parsed.fallback} />
                </div>
            ) : isStreaming ? (
                <p className="animate-pulse text-sm text-iris-muted">Menyusun kesimpulan...</p>
            ) : null}

            {/* 3. Kartu KPI */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <IrisCard>
                    <CardHeader className="p-4 pb-2">
                        <CardTitle className="text-sm font-medium text-iris-muted">Total omzet</CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 pt-0">
                        <p className="text-lg font-bold tabular-nums text-iris-foreground-strong">
                            {formatRupiah(report.kpi.total_omzet)}
                        </p>
                        {report.comparison && (
                            <ComparisonBadge
                                percentage={report.comparison.omzet_percentage}
                                label={report.comparison.label}
                            />
                        )}
                    </CardContent>
                </IrisCard>

                <IrisCard>
                    <CardHeader className="p-4 pb-2">
                        <CardTitle className="text-sm font-medium text-iris-muted">Item terjual</CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 pt-0">
                        <p className="text-lg font-bold tabular-nums text-iris-foreground-strong">
                            {formatNumber(report.kpi.total_qty)}
                        </p>
                        {report.comparison && (
                            <ComparisonBadge
                                percentage={report.comparison.qty_percentage}
                                label={report.comparison.label}
                            />
                        )}
                    </CardContent>
                </IrisCard>

                <IrisCard>
                    <CardHeader className="p-4 pb-2">
                        <CardTitle className="text-sm font-medium text-iris-muted">Jumlah transaksi</CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 pt-0">
                        <p className="text-lg font-bold tabular-nums text-iris-foreground-strong">
                            {formatNumber(report.kpi.total_transactions)}
                        </p>
                        {report.comparison && (
                            <ComparisonBadge
                                percentage={report.comparison.transactions_percentage}
                                label={report.comparison.label}
                            />
                        )}
                    </CardContent>
                </IrisCard>

                <IrisCard>
                    <CardHeader className="p-4 pb-2">
                        <CardTitle className="text-sm font-medium text-iris-muted">Produk terlaris</CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 pt-0">
                        {report.kpi.top_product ? (
                            <>
                                <p className="truncate text-base font-bold text-iris-foreground-strong" title={report.kpi.top_product.product_name}>
                                    {report.kpi.top_product.product_name}
                                </p>
                                <p className="mt-1 text-xs text-iris-muted tabular-nums">
                                    {formatNumber(report.kpi.top_product.total_qty)} item •{" "}
                                    {formatRupiah(report.kpi.top_product.total_revenue)}
                                </p>
                            </>
                        ) : (
                            <p className="text-base font-semibold text-iris-muted">Belum ada</p>
                        )}
                    </CardContent>
                </IrisCard>
            </div>

            {report.is_empty ? (
                <IrisCard className="border-dashed bg-iris-surface-muted">
                    <CardContent className="flex flex-col items-center justify-center gap-2 py-8 text-center">
                        <Icon icon="lucide:coffee" width={20} height={20} className="text-iris-subtle" />
                        <p className="text-sm font-semibold text-iris-foreground">
                            Belum ada transaksi tercatat pada periode ini
                        </p>
                        <p className="max-w-md text-xs text-iris-muted">
                            Grafik dan tabel produk akan muncul otomatis setelah transaksi kasir masuk pada rentang tanggal yang dipilih.
                        </p>
                    </CardContent>
                </IrisCard>
            ) : (
                <>
                    {/* 4. Bar chart horizontal top 5 produk */}
                    {chartData.length > 0 && (
                        <IrisCard>
                            <CardHeader className="p-4 pb-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <CardTitle className="text-sm font-semibold text-iris-foreground-strong">
                                        Produk terlaris ({chartData.length})
                                    </CardTitle>
                                    <span className="text-xs text-iris-muted">Berdasarkan jumlah item terjual</span>
                                </div>
                            </CardHeader>
                            <CardContent className="p-4 pt-1">
                                <div className="w-full" style={{ height: Math.max(170, chartData.length * 42) }}>
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart
                                            data={chartData}
                                            layout="vertical"
                                            margin={{ top: 4, right: 20, left: 4, bottom: 4 }}
                                        >
                                            <XAxis
                                                type="number"
                                                allowDecimals={false}
                                                axisLine={false}
                                                tickLine={false}
                                                tick={{ fill: "var(--color-iris-muted)", fontSize: 12 }}
                                            />
                                            <YAxis
                                                type="category"
                                                dataKey="name"
                                                width={128}
                                                axisLine={false}
                                                tickLine={false}
                                                tick={{ fill: "var(--color-iris-foreground)", fontSize: 12 }}
                                            />
                                            <Tooltip
                                                cursor={{ fill: "var(--color-iris-surface-hover)" }}
                                                contentStyle={{
                                                    backgroundColor: "var(--color-iris-surface)",
                                                    borderColor: "var(--color-iris-border)",
                                                    borderRadius: "0.5rem",
                                                }}
                                                labelStyle={{ color: "var(--color-iris-foreground-strong)" }}
                                                itemStyle={{ color: "var(--color-iris-foreground)" }}
                                                formatter={(value) => [
                                                    `${formatNumber(Number(value))} item`,
                                                    "Terjual",
                                                ]}
                                                labelFormatter={(_label, payload) => {
                                                    const first = payload?.[0]?.payload as
                                                        | { fullName?: string; total_revenue?: number }
                                                        | undefined;
                                                    if (!first) return "";
                                                    return `${first.fullName ?? ""} (${formatRupiah(first.total_revenue)})`;
                                                }}
                                            />
                                            <Bar dataKey="total_qty" barSize={20} radius={[0, 6, 6, 0]}>
                                                {chartData.map((entry, idx) => (
                                                    <Cell
                                                        key={entry.fullName}
                                                        fill={BAR_COLORS[idx % BAR_COLORS.length]}
                                                    />
                                                ))}
                                            </Bar>
                                        </BarChart>
                                    </ResponsiveContainer>
                                </div>
                            </CardContent>
                        </IrisCard>
                    )}

                    {/* 5. Tabel lengkap: angka rata kanan, format Rupiah, sortable, geser di mobile */}
                    {sortedRows.length > 0 && (
                        <IrisCard>
                            <CardHeader className="p-4 pb-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <CardTitle className="text-sm font-semibold text-iris-foreground-strong">
                                        Rincian produk terjual
                                    </CardTitle>
                                    <span className="text-xs font-medium text-iris-muted">
                                        {report.table_summary.scope_label}
                                    </span>
                                </div>
                            </CardHeader>
                            <CardContent className="p-0">
                                <Table className="min-w-[540px] text-[15px] text-iris-foreground">
                                    <TableHeader className="border-iris-border bg-iris-surface-muted">
                                        <TableRow className="hover:bg-transparent">
                                            <TableHead className="w-12">
                                                <IrisButton
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={() => handleSort("rank")}
                                                    aria-sort={sortKey === "rank" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                                                    aria-label="Urutkan berdasarkan peringkat"
                                                    className="gap-1 px-2"
                                                >
                                                    <span>#</span>
                                                    {renderSortIcon("rank")}
                                                </IrisButton>
                                            </TableHead>
                                            <TableHead>
                                                <IrisButton
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={() => handleSort("product_name")}
                                                    aria-sort={sortKey === "product_name" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                                                    aria-label="Urutkan berdasarkan produk"
                                                    className="gap-1 px-2"
                                                >
                                                    <span>Produk</span>
                                                    {renderSortIcon("product_name")}
                                                </IrisButton>
                                            </TableHead>
                                            <TableHead className="text-right">
                                                <IrisButton
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={() => handleSort("total_qty")}
                                                    aria-sort={sortKey === "total_qty" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                                                    aria-label="Urutkan berdasarkan jumlah terjual"
                                                    className="ml-auto gap-1 px-2"
                                                >
                                                    <span>Terjual</span>
                                                    {renderSortIcon("total_qty")}
                                                </IrisButton>
                                            </TableHead>
                                            <TableHead className="text-right">
                                                <IrisButton
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={() => handleSort("total_revenue")}
                                                    aria-sort={sortKey === "total_revenue" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                                                    aria-label="Urutkan berdasarkan omzet"
                                                    className="ml-auto gap-1 px-2"
                                                >
                                                    <span>Omzet</span>
                                                    {renderSortIcon("total_revenue")}
                                                </IrisButton>
                                            </TableHead>
                                            <TableHead className="text-right">
                                                <IrisButton
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={() => handleSort("revenue_share_percentage")}
                                                    aria-sort={sortKey === "revenue_share_percentage" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                                                    aria-label="Urutkan berdasarkan porsi omzet"
                                                    className="ml-auto gap-1 px-2"
                                                >
                                                    <span>Porsi</span>
                                                    {renderSortIcon("revenue_share_percentage")}
                                                </IrisButton>
                                            </TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {sortedRows.map((row) => (
                                            <TableRow key={row.product_id} className="border-iris-border hover:bg-iris-surface-muted">
                                                <TableCell className="font-medium tabular-nums text-iris-muted">
                                                    {row.rank}
                                                </TableCell>
                                                <TableCell>
                                                    <div className="font-semibold text-iris-foreground-strong">{row.product_name}</div>
                                                    <div className="text-xs text-iris-muted">{row.category}</div>
                                                </TableCell>
                                                <TableCell className="text-right tabular-nums text-iris-foreground">
                                                    {formatNumber(row.total_qty)}
                                                </TableCell>
                                                <TableCell className="text-right font-medium tabular-nums text-iris-foreground-strong">
                                                    {formatRupiah(row.total_revenue)}
                                                </TableCell>
                                                <TableCell className="text-right tabular-nums text-iris-muted">
                                                    {row.revenue_share_percentage.toFixed(1)}%
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-iris-border bg-iris-surface-muted px-4 py-3 text-xs text-iris-muted">
                                    <span>{report.table_summary.scope_label}</span>
                                    <span className="font-semibold tabular-nums text-iris-foreground">
                                        {report.table_summary.total_distinct_products >
                                        report.table_summary.listed_count
                                            ? `Subtotal ${report.table_summary.listed_count} teratas: ${formatRupiah(report.table_summary.listed_revenue_sum)} (Total periode: ${formatRupiah(report.table_summary.period_total_omzet)})`
                                            : `Total periode: ${formatNumber(report.table_summary.period_total_qty)} item • ${formatRupiah(report.table_summary.period_total_omzet)}`}
                                    </span>
                                </div>
                            </CardContent>
                        </IrisCard>
                    )}
                </>
            )}

            {/* 6. Maksimal 3 insight dan 1-2 saran tindakan */}
            {(parsed.insights || parsed.actions) && (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {parsed.insights && (
                        <IrisCard>
                            <CardHeader className="p-4 pb-2">
                                <CardTitle className="flex items-center gap-2 text-sm text-iris-foreground-strong">
                                    <Icon icon="lucide:lightbulb" width={16} height={16} className="text-iris-warning" />
                                    <span>Temuan utama</span>
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="p-4 pt-0 text-[15px]">
                                <MarkdownRenderer content={parsed.insights} />
                            </CardContent>
                        </IrisCard>
                    )}

                    {parsed.actions && (
                        <IrisCard>
                            <CardHeader className="p-4 pb-2">
                                <CardTitle className="flex items-center gap-2 text-sm text-iris-foreground-strong">
                                    <Icon icon="lucide:check-circle-2" width={16} height={16} className="text-iris-primary" />
                                    <span>Saran tindakan</span>
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="p-4 pt-0 text-[15px]">
                                <MarkdownRenderer content={parsed.actions} />
                            </CardContent>
                        </IrisCard>
                    )}
                </div>
            )}

            {/* 7. Chip pertanyaan lanjutan */}
            {report.follow_up_prompts.length > 0 && onFollowUp && (
                <div className="flex flex-wrap items-center gap-2 pt-2" role="group" aria-label="Pertanyaan lanjutan">
                    {report.follow_up_prompts.map((prompt) => (
                        <IrisButton
                            key={prompt}
                            type="button"
                            variant="outline"
                            disabled={disableFollowUp}
                            onClick={() => onFollowUp(prompt)}
                            className="gap-2 border-iris-border px-3 font-medium"
                        >
                            <span>{prompt}</span>
                            <Icon icon="lucide:arrow-up-right" width={16} height={16} aria-hidden="true" />
                        </IrisButton>
                    ))}
                </div>
            )}
        </div>
    );
};

export default SalesReportCard;
