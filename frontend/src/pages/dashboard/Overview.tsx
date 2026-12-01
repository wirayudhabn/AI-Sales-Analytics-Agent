import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import {
    Bar,
    BarChart,
    Cell,
    Pie,
    PieChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from "recharts";
import { ErrorState, Header, LoadingState, Sidebar } from "../../components";
import { comparePeriods, getSalesByCategory, getSummary, getTrend } from "../../services/analytics";
import { getProducts } from "../../services/products";
import { toApiError } from "../../services/api";
import type { CategorySalesResponse, CompareResponse, SalesSummary, TrendResponse } from "../../services/types";
import {
    CHART_COLORS,
    MONTH_NAMES,
    formatGrowth,
    formatNumber,
    formatRupiah,
    todayISO,
} from "../../utils/format";

type ChartPoint = { name: string; value: number; color: string };

const buildTicks = (data: ChartPoint[]) => {
    const maxValue = Math.max(...data.map((item) => item.value), 1);
    const magnitude = Math.pow(10, Math.floor(Math.log10(maxValue)));
    const step = Math.ceil(maxValue / 3 / magnitude) * magnitude || 1;
    return [0, step, step * 2, step * 3];
};

const formatTick = (value: number) => {
    if (value === 0) return "0";
    if (value >= 1000) return `${Math.round(value / 1000)}K`;
    return String(value);
};

const TrafficBarChart = ({
    data,
    height = 220,
}: {
    data: ChartPoint[];
    height?: number;
}) => {
    const ticks = buildTicks(data);
    const yMax = ticks[ticks.length - 1] || 1;

    return (
        <ResponsiveContainer width="100%" height={height}>
            <BarChart data={data} margin={{ top: 10, right: 0, left: 0, bottom: 0 }}>
                <XAxis
                    dataKey="name"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: "#4b5563", fontSize: 15 }}
                    interval={0}
                />
                <YAxis
                    axisLine={false}
                    tickLine={false}
                    width={40}
                    ticks={ticks}
                    domain={[0, yMax]}
                    tickFormatter={formatTick}
                    tick={{ fill: "#4b5563", fontSize: 13 }}
                />
                <Tooltip
                    cursor={{ fill: "transparent" }}
                    formatter={(value) => (value as number).toLocaleString("id-ID")}
                />
                <Bar dataKey="value" barSize={28} radius={14}>
                    {data.map((item) => (
                        <Cell key={item.name} fill={item.color} />
                    ))}
                </Bar>
            </BarChart>
        </ResponsiveContainer>
    );
};

const Overview = () => {
    const [hide, setHide] = useState(false);
    const [reloadKey, setReloadKey] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const [summary, setSummary] = useState<SalesSummary | null>(null);
    const [category, setCategory] = useState<CategorySalesResponse | null>(null);
    const [monthly, setMonthly] = useState<TrendResponse | null>(null);
    const [yearly, setYearly] = useState<TrendResponse | null>(null);
    const [compare, setCompare] = useState<CompareResponse | null>(null);
    const [productTotal, setProductTotal] = useState(0);

    const now = new Date();
    const year = now.getFullYear();
    const today = todayISO();
    const startYear = `${year}-01-01`;
    const monthDay = today.slice(5);

    useEffect(() => {
        let active = true;

        const load = async () => {
            setLoading(true);
            setError("");
            try {
                const [summaryRes, categoryRes, monthlyRes, yearlyRes, productsRes, compareRes] =
                    await Promise.all([
                        getSummary({ start_date: startYear, end_date: today }),
                        getSalesByCategory({ start_date: startYear, end_date: today }),
                        getTrend({ start_date: startYear, end_date: today, interval: "monthly" }),
                        getTrend({ start_date: `${year - 4}-01-01`, end_date: today, interval: "monthly" }),
                        getProducts({ page: 1, limit: 1 }),
                        comparePeriods({
                            period1_start: `${year - 1}-01-01`,
                            period1_end: `${year - 1}-${monthDay}`,
                            period2_start: startYear,
                            period2_end: today,
                        }),
                    ]);

                if (!active) return;
                setSummary(summaryRes);
                setCategory(categoryRes);
                setMonthly(monthlyRes);
                setYearly(yearlyRes);
                setProductTotal(productsRes.pagination.total_items);
                setCompare(compareRes);
            } catch (err) {
                if (active) setError(toApiError(err).message);
            } finally {
                if (active) setLoading(false);
            }
        };

        load();
        return () => {
            active = false;
        };
    }, [reloadKey]);

    const handleClick = () => {
        setHide(!hide);
    };

    const monthData: ChartPoint[] = MONTH_NAMES.map((name, index) => {
        const period = `${year}-${String(index + 1).padStart(2, "0")}`;
        const value = monthly?.data.find((item) => item.period === period)?.total_revenue ?? 0;
        return { name, value, color: CHART_COLORS[index % CHART_COLORS.length] };
    });

    const categoryData: ChartPoint[] = (category?.data ?? []).map((item, index) => ({
        name: item.category,
        value: item.total_revenue,
        color: CHART_COLORS[index % CHART_COLORS.length],
    }));

    const yearTotals = new Map<string, number>();
    (yearly?.data ?? []).forEach((item) => {
        const key = item.period.slice(0, 4);
        yearTotals.set(key, (yearTotals.get(key) ?? 0) + item.total_revenue);
    });
    const yearGrandTotal = Array.from(yearTotals.values()).reduce((sum, value) => sum + value, 0);
    const yearData: ChartPoint[] = Array.from(yearTotals.entries())
        .sort((a, b) => Number(b[0]) - Number(a[0]))
        .map(([name, value], index) => ({
            name,
            value: yearGrandTotal > 0 ? Math.round((value / yearGrandTotal) * 1000) / 10 : 0,
            color: CHART_COLORS[index % CHART_COLORS.length],
        }));

    const stats = [
        {
            title: "Total Revenue",
            value: formatRupiah(summary?.total_omzet ?? 0),
            growth: formatGrowth(compare?.changes.omzet_percentage),
            note: "Tahun ini",
        },
        {
            title: "Products Sold",
            value: formatNumber(category?.totals.total_qty ?? 0),
            growth: formatGrowth(compare?.changes.qty_percentage),
            note: "Tahun ini",
        },
        {
            title: "Additional Products",
            value: formatNumber(productTotal),
            growth: "—",
            note: "Total produk",
        },
    ];

    return (
        <div className="flex">
            {/* Sidebar */}
            <Sidebar hide={hide} page={1} />

            <div className="w-full">
                {/* Header */}
                <Header hide={hide} handleClick={handleClick} />

                {/* Content */}
                <main className="px-7 py-5 space-y-5">
                    {loading ? (
                        <LoadingState label="Memuat ringkasan penjualan..." />
                    ) : error ? (
                        <ErrorState message={error} onRetry={() => setReloadKey((key) => key + 1)} />
                    ) : (
                        <>
                            {/* Statistik */}
                            <div className="grid grid-cols-3 gap-5">
                                {stats.map((stat) => (
                                    <div
                                        key={stat.title}
                                        className="rounded-2xl border border-gray-300 px-6 py-5 space-y-1"
                                    >
                                        <p className="text-lg font-medium">{stat.title}</p>
                                        <div className="flex items-center justify-between">
                                            <p className="text-3xl font-semibold">{stat.value}</p>
                                            {stat.growth !== "—" && (
                                                <p
                                                    className={`text-xs flex items-center gap-1.5 ${
                                                        stat.growth.startsWith("-")
                                                            ? "text-red-600"
                                                            : "text-blue-600"
                                                    }`}
                                                >
                                                    {stat.growth}
                                                    <Icon
                                                        icon={
                                                            stat.growth.startsWith("-")
                                                                ? "lucide:trending-down"
                                                                : "lucide:trending-up"
                                                        }
                                                        className="text-base"
                                                    />
                                                </p>
                                            )}
                                        </div>
                                        <p className="text-gray-600">{stat.note}</p>
                                    </div>
                                ))}
                            </div>

                            {/* Traffic by Month */}
                            <div className="rounded-2xl border border-gray-300 px-6 py-5 space-y-3">
                                <p className="text-lg font-medium">Traffic by Month</p>
                                <TrafficBarChart data={monthData} />
                            </div>

                            <div className="grid grid-cols-2 gap-5">
                                {/* Traffic by Category */}
                                <div className="rounded-2xl border border-gray-300 px-6 py-5 space-y-3">
                                    <p className="text-lg font-medium">Traffic by Category</p>
                                    {categoryData.length > 0 ? (
                                        <TrafficBarChart data={categoryData} height={190} />
                                    ) : (
                                        <p className="py-16 text-center text-gray-500">Belum ada data</p>
                                    )}
                                </div>

                                {/* Traffic by Year */}
                                <div className="rounded-2xl border border-gray-300 px-6 py-5 space-y-5">
                                    <p className="text-lg font-medium">Traffic by Year</p>
                                    {yearData.length > 0 ? (
                                        <div className="flex items-center gap-10">
                                            <div className="size-30 shrink-0">
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <PieChart>
                                                        <Pie
                                                            data={yearData}
                                                            dataKey="value"
                                                            innerRadius={32}
                                                            outerRadius={60}
                                                            startAngle={90}
                                                            endAngle={-270}
                                                            stroke="none"
                                                        >
                                                            {yearData.map((item) => (
                                                                <Cell key={item.name} fill={item.color} />
                                                            ))}
                                                        </Pie>
                                                    </PieChart>
                                                </ResponsiveContainer>
                                            </div>

                                            <div className="flex-1 space-y-2 pr-3">
                                                {yearData.map((item) => (
                                                    <div
                                                        key={item.name}
                                                        className="flex items-center justify-between"
                                                    >
                                                        <div className="flex items-center gap-2">
                                                            <span
                                                                className="size-1.5 rounded-full"
                                                                style={{ backgroundColor: item.color }}
                                                            />
                                                            <p>{item.name}</p>
                                                        </div>
                                                        <p>{item.value}%</p>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    ) : (
                                        <p className="py-16 text-center text-gray-500">Belum ada data</p>
                                    )}
                                </div>
                            </div>
                        </>
                    )}
                </main>
            </div>
        </div>
    )
}

export default Overview;
