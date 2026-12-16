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
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "../ui/table";
import MarkdownRenderer from "./MarkdownRenderer";

type SortKey = "rank" | "product_name" | "total_qty" | "total_revenue" | "revenue_share_percentage";
type SortDir = "asc" | "desc";

type ParsedNarrative = {
    summary: string;
    insights: string;
    actions: string;
    fallback: string;
};

const BAR_COLORS = ["#2563eb", "#3b82f6", "#60a5fa", "#93c5fd", "#bfdbfe"];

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
        <Badge
            variant={isPositive ? "positive" : isNegative ? "negative" : "secondary"}
            className="mt-1.5 w-fit font-medium"
        >
            <Icon
                icon={
                    isPositive
                        ? "lucide:trending-up"
                        : isNegative
                          ? "lucide:trending-down"
                          : "lucide:minus"
                }
                width={12}
                height={12}
                aria-hidden="true"
            />
            <span>
                {sign}
                {percentage.toFixed(1)}% vs {label}
            </span>
        </Badge>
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
            return <Icon icon="lucide:arrow-up-down" width={13} height={13} className="text-gray-400" />;
        }
        return (
            <Icon
                icon={sortDir === "asc" ? "lucide:arrow-up" : "lucide:arrow-down"}
                width={13}
                height={13}
                className="text-blue-600"
            />
        );
    };

    return (
        <div className="w-full space-y-4">
            {/* 1. Judul, periode, dan jam data diambil */}
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-gray-200 pb-3">
                <div>
                    <h2 className="text-base font-bold text-gray-900 sm:text-lg">{report.title}</h2>
                    <p className="mt-0.5 text-xs text-gray-500">
                        Periode: {report.period.label}
                    </p>
                </div>
                <Badge variant="outline" className="shrink-0 text-gray-600">
                    <Icon icon="lucide:clock" width={12} height={12} aria-hidden="true" />
                    <span>Diambil {report.fetched_at_label}</span>
                </Badge>
            </div>

            {/* 2. Kesimpulan 1-2 kalimat */}
            {parsed.summary ? (
                <div className="rounded-lg bg-blue-50/60 px-3.5 py-2.5 text-sm text-gray-800 border border-blue-100">
                    <MarkdownRenderer content={parsed.summary} />
                </div>
            ) : parsed.fallback ? (
                <div className="text-sm text-gray-800">
                    <MarkdownRenderer content={parsed.fallback} />
                </div>
            ) : isStreaming ? (
                <p className="animate-pulse text-sm text-gray-500">Menyusun kesimpulan...</p>
            ) : null}

            {/* 3. Kartu KPI */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Card>
                    <CardHeader className="p-3.5 pb-1">
                        <CardTitle className="text-xs font-medium text-gray-500">Total Omzet</CardTitle>
                    </CardHeader>
                    <CardContent className="p-3.5 pt-0">
                        <p className="text-lg font-bold tabular-nums text-gray-900">
                            {formatRupiah(report.kpi.total_omzet)}
                        </p>
                        {report.comparison && (
                            <ComparisonBadge
                                percentage={report.comparison.omzet_percentage}
                                label={report.comparison.label}
                            />
                        )}
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="p-3.5 pb-1">
                        <CardTitle className="text-xs font-medium text-gray-500">Item Terjual</CardTitle>
                    </CardHeader>
                    <CardContent className="p-3.5 pt-0">
                        <p className="text-lg font-bold tabular-nums text-gray-900">
                            {formatNumber(report.kpi.total_qty)}
                        </p>
                        {report.comparison && (
                            <ComparisonBadge
                                percentage={report.comparison.qty_percentage}
                                label={report.comparison.label}
                            />
                        )}
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="p-3.5 pb-1">
                        <CardTitle className="text-xs font-medium text-gray-500">Jumlah Transaksi</CardTitle>
                    </CardHeader>
                    <CardContent className="p-3.5 pt-0">
                        <p className="text-lg font-bold tabular-nums text-gray-900">
                            {formatNumber(report.kpi.total_transactions)}
                        </p>
                        {report.comparison && (
                            <ComparisonBadge
                                percentage={report.comparison.transactions_percentage}
                                label={report.comparison.label}
                            />
                        )}
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="p-3.5 pb-1">
                        <CardTitle className="text-xs font-medium text-gray-500">Produk Terlaris</CardTitle>
                    </CardHeader>
                    <CardContent className="p-3.5 pt-0">
                        {report.kpi.top_product ? (
                            <>
                                <p className="truncate text-base font-bold text-gray-900" title={report.kpi.top_product.product_name}>
                                    {report.kpi.top_product.product_name}
                                </p>
                                <p className="mt-1 text-xs text-gray-500 tabular-nums">
                                    {formatNumber(report.kpi.top_product.total_qty)} item •{" "}
                                    {formatRupiah(report.kpi.top_product.total_revenue)}
                                </p>
                            </>
                        ) : (
                            <p className="text-base font-semibold text-gray-400">Belum ada</p>
                        )}
                    </CardContent>
                </Card>
            </div>

            {report.is_empty ? (
                <Card className="border-dashed bg-gray-50/70">
                    <CardContent className="flex flex-col items-center justify-center gap-2 py-8 text-center">
                        <Icon icon="lucide:coffee" width={28} height={28} className="text-gray-400" />
                        <p className="text-sm font-semibold text-gray-700">
                            Belum ada transaksi tercatat pada periode ini
                        </p>
                        <p className="max-w-md text-xs text-gray-500">
                            Grafik dan tabel produk akan muncul otomatis setelah transaksi kasir masuk pada rentang tanggal yang dipilih.
                        </p>
                    </CardContent>
                </Card>
            ) : (
                <>
                    {/* 4. Bar chart horizontal top 5 produk */}
                    {chartData.length > 0 && (
                        <Card>
                            <CardHeader className="p-4 pb-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <CardTitle>Top {chartData.length} Produk Terlaris</CardTitle>
                                    <span className="text-xs text-gray-500">Berdasarkan jumlah item terjual</span>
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
                                                tick={{ fill: "#6b7280", fontSize: 12 }}
                                            />
                                            <YAxis
                                                type="category"
                                                dataKey="name"
                                                width={128}
                                                axisLine={false}
                                                tickLine={false}
                                                tick={{ fill: "#1f2937", fontSize: 12 }}
                                            />
                                            <Tooltip
                                                cursor={{ fill: "#f3f4f6" }}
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
                        </Card>
                    )}

                    {/* 5. Tabel lengkap: angka rata kanan, format Rupiah, sortable, geser di mobile */}
                    {sortedRows.length > 0 && (
                        <Card>
                            <CardHeader className="p-4 pb-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <CardTitle>Rincian Produk Terjual</CardTitle>
                                    <span className="text-xs font-medium text-gray-500">
                                        {report.table_summary.scope_label}
                                    </span>
                                </div>
                            </CardHeader>
                            <CardContent className="p-0">
                                <Table className="min-w-[540px]">
                                    <TableHeader>
                                        <TableRow className="hover:bg-transparent">
                                            <TableHead className="w-12">
                                                <button
                                                    type="button"
                                                    onClick={() => handleSort("rank")}
                                                    aria-sort={sortKey === "rank" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                                                    className="inline-flex cursor-pointer items-center gap-1 font-semibold text-gray-600 hover:text-gray-900"
                                                >
                                                    <span>#</span>
                                                    {renderSortIcon("rank")}
                                                </button>
                                            </TableHead>
                                            <TableHead>
                                                <button
                                                    type="button"
                                                    onClick={() => handleSort("product_name")}
                                                    aria-sort={sortKey === "product_name" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                                                    className="inline-flex cursor-pointer items-center gap-1 font-semibold text-gray-600 hover:text-gray-900"
                                                >
                                                    <span>Produk</span>
                                                    {renderSortIcon("product_name")}
                                                </button>
                                            </TableHead>
                                            <TableHead className="text-right">
                                                <button
                                                    type="button"
                                                    onClick={() => handleSort("total_qty")}
                                                    aria-sort={sortKey === "total_qty" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                                                    className="inline-flex cursor-pointer items-center justify-end gap-1 font-semibold text-gray-600 hover:text-gray-900 ml-auto"
                                                >
                                                    <span>Terjual</span>
                                                    {renderSortIcon("total_qty")}
                                                </button>
                                            </TableHead>
                                            <TableHead className="text-right">
                                                <button
                                                    type="button"
                                                    onClick={() => handleSort("total_revenue")}
                                                    aria-sort={sortKey === "total_revenue" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                                                    className="inline-flex cursor-pointer items-center justify-end gap-1 font-semibold text-gray-600 hover:text-gray-900 ml-auto"
                                                >
                                                    <span>Omzet</span>
                                                    {renderSortIcon("total_revenue")}
                                                </button>
                                            </TableHead>
                                            <TableHead className="text-right">
                                                <button
                                                    type="button"
                                                    onClick={() => handleSort("revenue_share_percentage")}
                                                    aria-sort={sortKey === "revenue_share_percentage" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                                                    className="inline-flex cursor-pointer items-center justify-end gap-1 font-semibold text-gray-600 hover:text-gray-900 ml-auto"
                                                >
                                                    <span>Porsi</span>
                                                    {renderSortIcon("revenue_share_percentage")}
                                                </button>
                                            </TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {sortedRows.map((row) => (
                                            <TableRow key={row.product_id}>
                                                <TableCell className="tabular-nums text-gray-500 font-medium">
                                                    {row.rank}
                                                </TableCell>
                                                <TableCell>
                                                    <div className="font-semibold text-gray-900">{row.product_name}</div>
                                                    <div className="text-xs text-gray-500">{row.category}</div>
                                                </TableCell>
                                                <TableCell className="text-right tabular-nums">
                                                    {formatNumber(row.total_qty)}
                                                </TableCell>
                                                <TableCell className="text-right tabular-nums font-medium text-gray-900">
                                                    {formatRupiah(row.total_revenue)}
                                                </TableCell>
                                                <TableCell className="text-right tabular-nums text-gray-600">
                                                    {row.revenue_share_percentage.toFixed(1)}%
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 bg-gray-50/70 px-4 py-2.5 text-xs text-gray-600">
                                    <span>{report.table_summary.scope_label}</span>
                                    <span className="font-semibold tabular-nums text-gray-800">
                                        {report.table_summary.total_distinct_products >
                                        report.table_summary.listed_count
                                            ? `Subtotal ${report.table_summary.listed_count} teratas: ${formatRupiah(report.table_summary.listed_revenue_sum)} (Total periode: ${formatRupiah(report.table_summary.period_total_omzet)})`
                                            : `Total periode: ${formatNumber(report.table_summary.period_total_qty)} item • ${formatRupiah(report.table_summary.period_total_omzet)}`}
                                    </span>
                                </div>
                            </CardContent>
                        </Card>
                    )}
                </>
            )}

            {/* 6. Maksimal 3 insight dan 1-2 saran tindakan */}
            {(parsed.insights || parsed.actions) && (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {parsed.insights && (
                        <Card className="bg-white">
                            <CardHeader className="p-3.5 pb-1.5">
                                <CardTitle className="flex items-center gap-1.5 text-sm">
                                    <Icon icon="lucide:lightbulb" width={15} height={15} className="text-amber-500" />
                                    <span>Insight Utama</span>
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="p-3.5 pt-0 text-sm">
                                <MarkdownRenderer content={parsed.insights} />
                            </CardContent>
                        </Card>
                    )}

                    {parsed.actions && (
                        <Card className="bg-white">
                            <CardHeader className="p-3.5 pb-1.5">
                                <CardTitle className="flex items-center gap-1.5 text-sm">
                                    <Icon icon="lucide:check-circle-2" width={15} height={15} className="text-blue-600" />
                                    <span>Saran Tindakan</span>
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="p-3.5 pt-0 text-sm">
                                <MarkdownRenderer content={parsed.actions} />
                            </CardContent>
                        </Card>
                    )}
                </div>
            )}

            {/* 7. Chip pertanyaan lanjutan */}
            {report.follow_up_prompts.length > 0 && onFollowUp && (
                <div className="flex flex-wrap items-center gap-2 pt-1" role="group" aria-label="Pertanyaan lanjutan">
                    {report.follow_up_prompts.map((prompt) => (
                        <Button
                            key={prompt}
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={disableFollowUp}
                            onClick={() => onFollowUp(prompt)}
                            className="rounded-full text-xs font-medium text-gray-700 hover:border-blue-300 hover:bg-blue-50/70 hover:text-blue-700"
                        >
                            <span>{prompt}</span>
                            <Icon icon="lucide:arrow-up-right" width={12} height={12} aria-hidden="true" />
                        </Button>
                    ))}
                </div>
            )}
        </div>
    );
};

export default SalesReportCard;
