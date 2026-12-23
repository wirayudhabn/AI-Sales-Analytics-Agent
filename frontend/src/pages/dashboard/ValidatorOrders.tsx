import { useEffect, useState } from "react";
import {
    Dialog,
    EmptyState,
    ErrorState,
    Header,
    LoadingState,
    Sidebar,
    Table,
    type TableColumn,
} from "../../components";
import { toApiError } from "../../services/api";
import { getValidatorOrders, validateOrderDeletion } from "../../services/orders";
import type { Order, Pagination } from "../../services/types";
import { formatDate, formatRupiah, todayISO } from "../../utils/format";

type StatusFilter = "pending" | "approved" | "rejected" | "all_requests";

const PAGE_SIZE = 10;

const statusBadge = (status?: Order["deletion_status"]) => {
    switch (status) {
        case "pending":
            return (
                <span className="inline-flex rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                    Menunggu Validasi
                </span>
            );
        case "approved":
            return (
                <span className="inline-flex rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-medium text-red-800">
                    Dihapus
                </span>
            );
        case "rejected":
            return (
                <span className="inline-flex rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-700">
                    Ditolak
                </span>
            );
        default:
            return (
                <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                    Aktif
                </span>
            );
    }
};

const ValidatorOrders = () => {
    const [hide, setHide] = useState(false);
    const [mobileNavOpen, setMobileNavOpen] = useState(false);
    const [page, setPage] = useState(1);
    const [startDate, setStartDate] = useState(() => todayISO());
    const [endDate, setEndDate] = useState(() => todayISO());
    const [draftStart, setDraftStart] = useState(() => todayISO());
    const [draftEnd, setDraftEnd] = useState(() => todayISO());
    const [statusFilter, setStatusFilter] = useState<StatusFilter>("pending");

    const [orders, setOrders] = useState<Order[]>([]);
    const [pagination, setPagination] = useState<Pagination | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [filterError, setFilterError] = useState("");
    const [reloadKey, setReloadKey] = useState(0);

    const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
    const [validatorNote, setValidatorNote] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [actionError, setActionError] = useState("");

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

        getValidatorOrders({
            page,
            limit: PAGE_SIZE,
            start_date: startDate || undefined,
            end_date: endDate || undefined,
            deletion_status: statusFilter,
        })
            .then((res) => {
                if (!active) return;
                setOrders(res.data);
                setPagination(res.pagination);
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
    }, [page, startDate, endDate, statusFilter, reloadKey]);

    const applyFilter = () => {
        if (draftStart && draftEnd && draftEnd < draftStart) {
            setFilterError("Tanggal akhir tidak boleh lebih awal dari tanggal mulai");
            return;
        }
        setFilterError("");
        setPage(1);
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
        setStatusFilter("pending");
        setPage(1);
    };

    const openModal = (order: Order) => {
        setSelectedOrder(order);
        setValidatorNote(order.validator_note ?? "");
        setActionError("");
    };

    const handleValidate = async (action: "approve" | "reject") => {
        if (!selectedOrder) return;
        setSubmitting(true);
        setActionError("");
        try {
            await validateOrderDeletion(selectedOrder._id, {
                action,
                note: validatorNote.trim() || undefined,
            });
            setSelectedOrder(null);
            setReloadKey((k) => k + 1);
        } catch (err) {
            setActionError(toApiError(err).message);
        } finally {
            setSubmitting(false);
        }
    };

    const columns: TableColumn<Order>[] = [
        { key: "transaction_id", header: "Order #" },
        {
            key: "transaction_time",
            header: "Tanggal",
            render: (row) => formatDate(row.transaction_time),
        },
        {
            key: "cashier_name",
            header: "Nama Kasir",
            render: (row) => row.cashier_name ?? "Tidak diketahui",
        },
        {
            key: "total",
            header: "Total",
            align: "right",
            render: (row) => formatRupiah(row.total),
        },
        {
            key: "payment_method",
            header: "Metode",
            render: (row) => <span className="uppercase">{row.payment_method}</span>,
        },
        {
            key: "deletion_status",
            header: "Status",
            render: (row) => statusBadge(row.deletion_status),
        },
        {
            key: "deletion_reason",
            header: "Alasan Kasir",
            render: (row) => (
                <span className="line-clamp-2 max-w-52 text-xs text-gray-600">
                    {row.deletion_reason || "-"}
                </span>
            ),
        },
        {
            key: "action",
            header: "Aksi",
            align: "center",
            render: (row) => (
                <button
                    type="button"
                    onClick={() => openModal(row)}
                    className="cursor-pointer rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100"
                >
                    Detail / Validasi
                </button>
            ),
        },
    ];

    const totalPages = pagination?.total_pages ?? 1;

    return (
        <div className="flex min-h-dvh min-w-0">
            <Sidebar
                hide={hide}
                mobileOpen={mobileNavOpen}
                onMobileNavigate={() => setMobileNavOpen(false)}
                page={7}
            />

            <div className="w-full min-w-0">
                <Header hide={hide} mobileOpen={mobileNavOpen} handleClick={handleClick} />

                <main className="mx-auto min-w-0 w-full max-w-screen-2xl space-y-5 px-4 py-4 sm:px-6 sm:py-5 lg:px-7">
                    <div className="mb-2">
                        <h1 className="text-xl font-semibold">Validasi Transaksi</h1>
                        <p className="text-sm text-gray-500">
                            Tinjau dan setujui atau tolak pengajuan penghapusan transaksi (soft delete) dari kasir.
                        </p>
                    </div>

                    {/* Filter */}
                    <div className="flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-4">
                        <div className="flex flex-col gap-1">
                            <label htmlFor="val-start" className="text-xs font-medium text-gray-600">
                                Tanggal Mulai
                            </label>
                            <input
                                id="val-start"
                                type="date"
                                value={draftStart}
                                onChange={(e) => setDraftStart(e.target.value)}
                                className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
                            />
                        </div>
                        <div className="flex flex-col gap-1">
                            <label htmlFor="val-end" className="text-xs font-medium text-gray-600">
                                Tanggal Akhir
                            </label>
                            <input
                                id="val-end"
                                type="date"
                                value={draftEnd}
                                onChange={(e) => setDraftEnd(e.target.value)}
                                className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
                            />
                        </div>
                        <div className="flex flex-col gap-1">
                            <label htmlFor="val-status" className="text-xs font-medium text-gray-600">
                                Status
                            </label>
                            <select
                                id="val-status"
                                value={statusFilter}
                                onChange={(e) => {
                                    setStatusFilter(e.target.value as StatusFilter);
                                    setPage(1);
                                }}
                                className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
                            >
                                <option value="pending">Menunggu Validasi</option>
                                <option value="approved">Disetujui Hapus</option>
                                <option value="rejected">Ditolak</option>
                                <option value="all_requests">Semua Pengajuan Hapus</option>
                            </select>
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

                    {/* Tabel */}
                    <div className="rounded-xl border border-gray-200 bg-white p-4">
                        {loading ? (
                            <LoadingState message="Memuat daftar transaksi..." />
                        ) : error ? (
                            <ErrorState message={error} onRetry={() => setReloadKey((k) => k + 1)} />
                        ) : orders.length === 0 ? (
                            <EmptyState message="Tidak ada pengajuan hapus transaksi pada rentang tanggal ini." />
                        ) : (
                            <>
                                <Table
                                    columns={columns}
                                    data={orders}
                                    rowKey={(row) => row._id}
                                />
                                {totalPages > 1 && (
                                    <div className="mt-4 flex items-center justify-between text-sm text-gray-600">
                                        <span>
                                            Halaman {page} dari {totalPages}
                                        </span>
                                        <div className="flex gap-2">
                                            <button
                                                type="button"
                                                disabled={page <= 1}
                                                onClick={() => setPage((p) => Math.max(1, p - 1))}
                                                className="cursor-pointer rounded-lg border border-gray-300 px-3 py-1.5 disabled:cursor-not-allowed disabled:opacity-50"
                                            >
                                                Sebelumnya
                                            </button>
                                            <button
                                                type="button"
                                                disabled={page >= totalPages}
                                                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                                className="cursor-pointer rounded-lg border border-gray-300 px-3 py-1.5 disabled:cursor-not-allowed disabled:opacity-50"
                                            >
                                                Berikutnya
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                </main>
            </div>

            {selectedOrder && (
                <Dialog
                    open={Boolean(selectedOrder)}
                    onClose={() => setSelectedOrder(null)}
                    labelledBy="validator-dialog-title"
                    className="w-full max-w-lg"
                >
                    <div className="space-y-4">
                        <div className="flex items-start justify-between gap-4">
                            <div>
                                <h2 id="validator-dialog-title" className="text-lg font-semibold">
                                    Validasi Order #{selectedOrder.transaction_id}
                                </h2>
                                <p className="text-xs text-gray-500">
                                    {formatDate(selectedOrder.transaction_time)} • Kasir:{" "}
                                    {selectedOrder.cashier_name ?? "Tidak diketahui"}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setSelectedOrder(null)}
                                className="flex size-9 cursor-pointer items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100"
                                aria-label="Tutup"
                            >
                                &times;
                            </button>
                        </div>

                        <div className="flex items-center gap-2 text-sm">
                            <span className="text-gray-600">Status saat ini:</span>
                            {statusBadge(selectedOrder.deletion_status)}
                        </div>

                        {selectedOrder.deletion_reason && (
                            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
                                <p className="font-medium text-amber-900">Alasan Penghapusan dari Kasir:</p>
                                <p className="mt-1 text-amber-800">{selectedOrder.deletion_reason}</p>
                            </div>
                        )}

                        <div className="max-h-48 overflow-y-auto rounded-lg border border-gray-200">
                            <table className="w-full text-sm">
                                <thead className="bg-gray-50 text-left text-xs text-gray-600">
                                    <tr>
                                        <th className="px-3 py-2">Produk</th>
                                        <th className="px-3 py-2 text-right">Qty</th>
                                        <th className="px-3 py-2 text-right">Subtotal</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {selectedOrder.items.map((item, idx) => (
                                        <tr key={`${item.product_id}-${idx}`} className="border-t border-gray-100">
                                            <td className="px-3 py-2">{item.product_name}</td>
                                            <td className="px-3 py-2 text-right">{item.qty}</td>
                                            <td className="px-3 py-2 text-right">
                                                {formatRupiah(item.price_at_sale * item.qty)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        <p className="text-right text-base font-semibold">
                            Total: {formatRupiah(selectedOrder.total)}
                        </p>

                        <div className="space-y-1.5">
                            <label htmlFor="validator-note" className="text-xs font-medium text-gray-700">
                                Catatan Validator (Opsional)
                            </label>
                            <textarea
                                id="validator-note"
                                rows={2}
                                value={validatorNote}
                                onChange={(e) => setValidatorNote(e.target.value)}
                                placeholder="Tambahkan catatan validasi..."
                                className="w-full rounded-lg border border-gray-300 p-2.5 text-sm"
                            />
                        </div>

                        {actionError && <p className="text-sm text-red-600">{actionError}</p>}

                        <div className="flex flex-wrap justify-end gap-2 pt-2">
                            <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleValidate("reject")}
                                className="cursor-pointer rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                            >
                                Tolak Permintaan
                            </button>
                            <button
                                type="button"
                                disabled={submitting || selectedOrder.deletion_status === "approved"}
                                onClick={() => handleValidate("approve")}
                                className="cursor-pointer rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
                            >
                                Setujui Hapus (Soft Delete)
                            </button>
                        </div>
                    </div>
                </Dialog>
            )}
        </div>
    );
};

export default ValidatorOrders;
