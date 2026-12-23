import { useEffect, useState } from "react";
import {
    EmptyState,
    ErrorState,
    Header,
    LoadingState,
    Sidebar,
    Table,
    type TableColumn,
} from "../../components";
import { toApiError } from "../../services/api";
import { getCashierClosing } from "../../services/orders";
import type { CashierClosingResponse, CashierClosingRow } from "../../services/types";
import { formatNumber, formatRupiah, todayISO } from "../../utils/format";

const CashierClosing = () => {
    const [hide, setHide] = useState(false);
    const [mobileNavOpen, setMobileNavOpen] = useState(false);
    const [startDate, setStartDate] = useState(() => todayISO());
    const [endDate, setEndDate] = useState(() => todayISO());
    const [draftStart, setDraftStart] = useState(() => todayISO());
    const [draftEnd, setDraftEnd] = useState(() => todayISO());

    const [closingData, setClosingData] = useState<CashierClosingResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [filterError, setFilterError] = useState("");
    const [reloadKey, setReloadKey] = useState(0);

    const handleClick = () => {
        if (typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches) {
            setMobileNavOpen((prev) => !prev);
            return;
        }
        setHide((prev) => !prev);
    };

    useEffect(() => {
        let active = true;
        setLoading(true);
        setError("");

        getCashierClosing({
            start_date: startDate || undefined,
            end_date: endDate || undefined,
        })
            .then((res) => {
                if (!active) return;
                setClosingData(res);
            })
            .catch((err) => {
                if (!active) return;
                setError(toApiError(err).message);
            })
            .finally(() => {
                if (!active) return;
                setLoading(false);
            });

        return () => {
            active = false;
        };
    }, [startDate, endDate, reloadKey]);

    const applyFilter = () => {
        if (draftStart && draftEnd && draftEnd < draftStart) {
            setFilterError("Tanggal akhir tidak boleh lebih awal dari tanggal mulai");
            return;
        }
        setFilterError("");
        setStartDate(draftStart);
        setEndDate(draftEnd);
    };

    const resetFilter = () => {
        const today = todayISO();
        setFilterError("");
        setDraftStart(today);
        setDraftEnd(today);
        setStartDate(today);
        setEndDate(today);
    };

    const columns: TableColumn<CashierClosingRow>[] = [
        {
            key: "cashier_name",
            header: "Nama Kasir",
            render: (row) => (
                <div>
                    <p className="font-medium text-gray-900">{row.cashier_name}</p>
                    {row.email && <p className="text-xs text-gray-500">{row.email}</p>}
                </div>
            ),
        },
        {
            key: "total_transactions",
            header: "Transaksi",
            align: "right",
            render: (row) => formatNumber(row.total_transactions),
        },
        {
            key: "total_items",
            header: "Item Terjual",
            align: "right",
            render: (row) => formatNumber(row.total_items),
        },
        {
            key: "tunai",
            header: "Tunai",
            align: "right",
            render: (row) => formatRupiah(row.tunai),
        },
        {
            key: "qris",
            header: "QRIS",
            align: "right",
            render: (row) => formatRupiah(row.qris),
        },
        {
            key: "transfer",
            header: "Transfer",
            align: "right",
            render: (row) => formatRupiah(row.transfer),
        },
        {
            key: "void_count",
            header: "Void / Pending",
            align: "center",
            render: (row) => (
                <div className="flex items-center justify-center gap-1.5 text-xs">
                    <span className="rounded bg-red-100 px-2 py-0.5 font-medium text-red-700">
                        {row.void_count} Void
                    </span>
                    {row.pending_delete_count > 0 && (
                        <span className="rounded bg-amber-100 px-2 py-0.5 font-medium text-amber-700">
                            {row.pending_delete_count} Pending
                        </span>
                    )}
                </div>
            ),
        },
        {
            key: "total_revenue",
            header: "Total Omzet",
            align: "right",
            render: (row) => (
                <span className="font-semibold text-gray-900">{formatRupiah(row.total_revenue)}</span>
            ),
        },
    ];

    const rows = closingData?.data ?? [];
    const summary = closingData?.summary;

    return (
        <div className="flex min-h-dvh min-w-0">
            <Sidebar
                hide={hide}
                mobileOpen={mobileNavOpen}
                onMobileNavigate={() => setMobileNavOpen(false)}
                page={6}
            />

            <div className="w-full min-w-0">
                <Header hide={hide} mobileOpen={mobileNavOpen} handleClick={handleClick} />

                <main className="mx-auto min-w-0 w-full max-w-screen-2xl space-y-5 px-4 py-4 sm:px-6 sm:py-5 lg:px-7">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h1 className="text-xl font-semibold">Closing Kasir</h1>
                            <p className="text-sm text-gray-500">
                                Rekap harian transaksi valid per kasir (tidak termasuk transaksi yang sudah di-soft-delete).
                            </p>
                        </div>
                    </div>

                    {/* Filter Tanggal */}
                    <div className="flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-4">
                        <div className="flex flex-col gap-1">
                            <label htmlFor="closing-start" className="text-xs font-medium text-gray-600">
                                Tanggal Mulai
                            </label>
                            <input
                                id="closing-start"
                                type="date"
                                value={draftStart}
                                onChange={(e) => setDraftStart(e.target.value)}
                                className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
                            />
                        </div>
                        <div className="flex flex-col gap-1">
                            <label htmlFor="closing-end" className="text-xs font-medium text-gray-600">
                                Tanggal Akhir
                            </label>
                            <input
                                id="closing-end"
                                type="date"
                                value={draftEnd}
                                onChange={(e) => setDraftEnd(e.target.value)}
                                className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
                            />
                        </div>
                        <button
                            type="button"
                            onClick={applyFilter}
                            className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
                        >
                            Terapkan
                        </button>
                        <button
                            type="button"
                            onClick={resetFilter}
                            className="cursor-pointer rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                        >
                            Reset
                        </button>
                        {filterError && <p className="w-full text-sm text-red-600">{filterError}</p>}
                    </div>

                    {/* Ringkasan */}
                    {summary && (
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                            <div className="rounded-xl border border-gray-200 bg-white p-4">
                                <p className="text-xs font-medium text-gray-500">Total Transaksi Valid</p>
                                <p className="mt-1 text-2xl font-bold text-gray-900">
                                    {formatNumber(summary.total_transactions)}
                                </p>
                            </div>
                            <div className="rounded-xl border border-gray-200 bg-white p-4">
                                <p className="text-xs font-medium text-gray-500">Total Omzet Bersih</p>
                                <p className="mt-1 text-2xl font-bold text-blue-600">
                                    {formatRupiah(summary.total_revenue)}
                                </p>
                            </div>
                            <div className="rounded-xl border border-gray-200 bg-white p-4">
                                <p className="text-xs font-medium text-gray-500">Kasir Aktif</p>
                                <p className="mt-1 text-2xl font-bold text-gray-900">
                                    {formatNumber(summary.active_cashiers)}
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Tabel */}
                    <div className="rounded-xl border border-gray-200 bg-white p-4">
                        {loading ? (
                            <LoadingState message="Memuat data closing kasir..." />
                        ) : error ? (
                            <ErrorState message={error} onRetry={() => setReloadKey((k) => k + 1)} />
                        ) : rows.length === 0 ? (
                            <EmptyState message="Tidak ada data transaksi pada rentang tanggal ini." />
                        ) : (
                            <Table
                                columns={columns}
                                data={rows}
                                rowKey={(row) => row.cashier_id ?? row.cashier_name}
                            />
                        )}
                    </div>
                </main>
            </div>
        </div>
    );
};

export default CashierClosing;
