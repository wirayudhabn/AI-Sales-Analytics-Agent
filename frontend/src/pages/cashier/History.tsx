import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { Dialog, EmptyState, ErrorState, LoadingState, SidebarCashier, Table } from "../../components";
import type { TableColumn } from "../../components";
import { db, type PendingOrder } from "../../db/offlineDb";
import { getTodayOrders, requestDeleteOrder } from "../../services/orders";
import { useAuth } from "../../context/AuthContext";
import { toApiError } from "../../services/api";
import type { Order } from "../../services/types";
import { formatDate, formatRupiah } from "../../utils/format";

type Transaction = {
    receiptNo: string;
    date: string;
    paymentMethod: string;
    itemCount: string;
    total: number;
    order: Order;
};

const ReceiptRow = ({ label, value }: { label: string; value: string }) => (
    <div className="flex min-w-0 flex-wrap justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 break-words [overflow-wrap:anywhere]">{label}</p>
        <p className="min-w-0 break-words text-right [overflow-wrap:anywhere]">{value}</p>
    </div>
);

const TransactionDetail = ({ order, onClose }: { order: Order; onClose: () => void }) => {
    const totalQty = order.items.reduce((sum, item) => sum + item.qty, 0);

    return (
        <Dialog open onClose={onClose} labelledBy="receipt-dialog-title" className="w-full max-w-md space-y-3 rounded-xl">
            <h2 id="receipt-dialog-title" className="sr-only">Struk transaksi</h2>
                {/* Area yang akan dicetak */}
                <div id="printable-receipt" className="max-h-[70dvh] overflow-y-auto rounded-xl bg-white px-4 py-5 text-base sm:max-h-[75dvh] sm:px-8 sm:py-8 sm:text-lg">
                    <div className="text-center space-y-1 pb-5 border-b border-gray-300">
                        <p className="text-2xl font-semibold">Indo Cafe</p>
                        <p className="text-gray-600 text-base">Jl. raya cafe No.88 Denpasar</p>
                        <p className="text-gray-600 text-base">Tlp: (021) 123-4567</p>
                    </div>

                    <div className="py-5 border-b border-gray-300">
                        <ReceiptRow label="Nomor Struk" value={order.transaction_id} />
                        <ReceiptRow label="Tanggal" value={formatDate(order.transaction_time)} />
                        <ReceiptRow label="Metode Bayar" value={order.payment_method} />
                        <ReceiptRow label="Jumlah Item" value={`${totalQty}`} />
                    </div>

                    <div className="py-5 border-b border-gray-300">
                        {order.items.map((item, index) => (
                            <ReceiptRow
                                key={`${item.product_id}-${index}`}
                                label={`${item.product_name} x${item.qty}`}
                                value={formatRupiah(item.price_at_sale * item.qty)}
                            />
                        ))}
                    </div>

                    <div className="py-4 border-b border-gray-300 font-semibold">
                        <ReceiptRow label="Total" value={formatRupiah(order.total)} />
                    </div>

                    <p className="text-center text-gray-600 text-base pt-5">
                        Terima kasih atas kunjungan Anda!
                    </p>
                </div>

                {/* Tombol aksi modal (tidak ikut tercetak) */}
                <div className="grid grid-cols-2 gap-2">
                    <button
                        type="button"
                        onClick={onClose}
                        className="min-h-11 cursor-pointer rounded-lg bg-white py-2 hover:bg-gray-100"
                    >
                        Close
                    </button>
                    <button
                        type="button"
                        onClick={() => window.print()}
                        className="min-h-11 cursor-pointer rounded-lg bg-blue-600 py-2 text-white hover:bg-blue-700"
                    >
                        Print
                    </button>
                </div>
            </Dialog>
    );
};

function pendingToOrder(pending: PendingOrder): Order {
    return {
        _id: pending.offline_id,
        transaction_id: `OFF-${pending.offline_id.slice(0, 6).toUpperCase()} (Belum Sync)`,
        source: "pos",
        cashier_id: pending.cashier_name,
        items: pending.items.map((item) => ({
            product_id: item.product_id,
            product_name: item.name,
            category: "",
            qty: item.qty,
            price_at_sale: item.price,
            cost_at_sale: 0,
        })),
        total: pending.total,
        payment_method: pending.payment_method,
        transaction_time: pending.transaction_time,
        createdAt: pending.transaction_time,
    };
}

const History = () => {
    const { user } = useAuth();
    const [orders, setOrders] = useState<Order[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [reloadKey, setReloadKey] = useState(0);
    const [selected, setSelected] = useState<Order | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<Order | null>(null);
    const [deleteReason, setDeleteReason] = useState("");
    const [deleteError, setDeleteError] = useState("");
    const [deleting, setDeleting] = useState(false);
    const [summary, setSummary] = useState({ transactions: 0, omzet: 0 });

    useEffect(() => {
        let active = true;

        const load = async () => {
            setLoading(true);
            setError("");

            let localPending: PendingOrder[] = [];
            try {
                const allPending = await db.pendingOrders.toArray();
                localPending = allPending.filter((p) => {
                    const pendingCashierId = (p as PendingOrder & { cashier_id?: string }).cashier_id;
                    return !pendingCashierId || !user?._id || pendingCashierId === user._id;
                });
            } catch {
                localPending = [];
            }

            const localOrders = localPending
                .sort((a, b) => b.transaction_time.localeCompare(a.transaction_time))
                .map(pendingToOrder);
            const localOmzet = localPending.reduce((sum, o) => sum + o.total, 0);

            if (!navigator.onLine) {
                if (!active) return;
                setOrders(localOrders);
                setSummary({
                    transactions: localOrders.length,
                    omzet: localOmzet,
                });
                setLoading(false);
                return;
            }

            try {
                const response = await getTodayOrders();
                if (!active) return;
                setOrders([...localOrders, ...response.data]);
                setSummary({
                    transactions: response.total_transactions + localOrders.length,
                    omzet: response.total_omzet + localOmzet,
                });
            } catch (err: unknown) {
                if (!active) return;
                if (axios.isAxiosError(err) && !err.response) {
                    setOrders(localOrders);
                    setSummary({
                        transactions: localOrders.length,
                        omzet: localOmzet,
                    });
                } else {
                    setError(toApiError(err).message);
                }
            } finally {
                if (active) setLoading(false);
            }
        };

        load();
        return () => {
            active = false;
        };
    }, [reloadKey]);

    const transactions = useMemo<Transaction[]>(
        () =>
            orders.map((order) => ({
                receiptNo: order.transaction_id,
                date: formatDate(order.transaction_time),
                paymentMethod: order.payment_method,
                itemCount: `${order.items.reduce((sum, item) => sum + item.qty, 0)} item`,
                total: order.total,
                order,
            })),
        [orders],
    );

    const handleRequestDelete = async () => {
        if (!deleteTarget) return;
        const trimmed = deleteReason.trim();
        if (trimmed.length < 5) {
            setDeleteError("Alasan penghapusan minimal 5 karakter.");
            return;
        }
        setDeleting(true);
        setDeleteError("");
        try {
            await requestDeleteOrder(deleteTarget._id, trimmed);
            setDeleteTarget(null);
            setDeleteReason("");
            setReloadKey((k) => k + 1);
        } catch (err) {
            setDeleteError(toApiError(err).message);
        } finally {
            setDeleting(false);
        }
    };

    const columns: TableColumn<Transaction>[] = [
        { key: "receiptNo", header: "Nomor Struk" },
        { key: "date", header: "Tanggal" },
        {
            key: "cashier",
            header: "Kasir",
            render: (row) => row.order.cashier_name ?? "Tidak diketahui",
        },
        { key: "paymentMethod", header: "Metode Bayar" },
        { key: "itemCount", header: "Jumlah Item" },
        {
            key: "total",
            header: "Total Tagihan",
            render: (row) => formatRupiah(row.total),
        },
        {
            key: "status",
            header: "Status",
            render: (row) => {
                const status = row.order.deletion_status;
                if (status === "pending") {
                    return (
                        <span className="inline-flex rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                            Menunggu Validasi
                        </span>
                    );
                }
                if (status === "approved") {
                    return (
                        <span className="inline-flex rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-medium text-red-800">
                            Dihapus
                        </span>
                    );
                }
                if (status === "rejected") {
                    return (
                        <span className="inline-flex rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-700">
                            Ditolak
                        </span>
                    );
                }
                return (
                    <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                        Aktif
                    </span>
                );
            },
        },
        {
            key: "action",
            header: "Aksi",
            render: (row) => {
                const status = row.order.deletion_status;
                const canRequestDelete = status !== "approved" && status !== "pending";
                return (
                    <div className="flex items-center gap-1">
                        <button
                            type="button"
                            onClick={() => setSelected(row.order)}
                            aria-label="Cetak struk"
                            className="flex size-10 cursor-pointer items-center justify-center rounded-lg text-blue-600 hover:bg-blue-50"
                        >
                            <svg viewBox="0 0 24 24" className="size-4" fill="currentColor">
                                <path d="M19 8H5a3 3 0 0 0-3 3v6h4v4h12v-4h4v-6a3 3 0 0 0-3-3zm-3 11H8v-5h8v5zm3-7a1 1 0 1 1 0-2 1 1 0 0 1 0 2zM18 3H6v4h12V3z" />
                            </svg>
                        </button>
                        {canRequestDelete && (
                            <button
                                type="button"
                                onClick={() => {
                                    setDeleteTarget(row.order);
                                    setDeleteReason("");
                                    setDeleteError("");
                                }}
                                className="cursor-pointer rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
                            >
                                Ajukan Hapus
                            </button>
                        )}
                    </div>
                );
            },
        },
    ];

    return (
        <div className="flex min-h-dvh min-w-0">
            {/* Sidebar */}
            <SidebarCashier page={2} />

            {/* Content */}
            <main className="mx-auto min-w-0 w-full max-w-screen-2xl flex-1 space-y-5 px-4 pt-[calc(4.5rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] sm:px-6 md:pt-5 md:pb-5 lg:px-7">
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                        <h1 className="text-xl font-semibold">Riwayat</h1>
                        <p className="text-sm text-gray-500">Transaksi POS hari ini</p>
                    </div>
                    <div className="min-w-0 break-words text-sm text-gray-600 sm:text-right [overflow-wrap:anywhere]">
                        {summary.transactions} transaksi &middot; {formatRupiah(summary.omzet)}
                    </div>
                </div>

                {loading ? (
                    <LoadingState label="Memuat riwayat transaksi..." />
                ) : error ? (
                    <ErrorState message={error} onRetry={() => setReloadKey((key) => key + 1)} />
                ) : transactions.length === 0 ? (
                    <EmptyState message="Belum ada transaksi hari ini" />
                ) : (
                    <Table<Transaction>
                        columns={columns}
                        data={transactions}
                        totalData={transactions.length}
                        totalPages={1}
                        page={1}
                        pageSize={transactions.length}
                        rowKey={(row) => row.receiptNo}
                    />
                )}
            </main>

            {selected && <TransactionDetail order={selected} onClose={() => setSelected(null)} />}

            {deleteTarget && (
                <Dialog
                    open={Boolean(deleteTarget)}
                    onClose={() => setDeleteTarget(null)}
                    labelledBy="delete-request-title"
                    className="w-full max-w-md space-y-4 rounded-xl"
                >
                    <div className="flex items-start justify-between gap-3">
                        <div>
                            <h2 id="delete-request-title" className="text-lg font-semibold">
                                Ajukan Hapus Transaksi
                            </h2>
                            <p className="text-xs text-gray-500">
                                {deleteTarget.transaction_id} &middot; {formatRupiah(deleteTarget.total)}
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => setDeleteTarget(null)}
                            className="flex size-9 cursor-pointer items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100"
                            aria-label="Tutup"
                        >
                            &times;
                        </button>
                    </div>

                    <div className="rounded-lg bg-gray-50 p-3 text-xs text-gray-700">
                        <p className="font-medium">Ringkasan Item:</p>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4">
                            {deleteTarget.items.map((item, idx) => (
                                <li key={`${item.product_id}-${idx}`}>
                                    {item.product_name} x{item.qty}
                                </li>
                            ))}
                        </ul>
                    </div>

                    <div className="space-y-1.5">
                        <label htmlFor="delete-reason" className="text-xs font-medium text-gray-700">
                            Alasan Penghapusan <span className="text-red-500">*</span>
                        </label>
                        <textarea
                            id="delete-reason"
                            rows={3}
                            value={deleteReason}
                            onChange={(e) => setDeleteReason(e.target.value)}
                            placeholder="Contoh: Salah input metode pembayaran atau pelanggan membatalkan pesanan..."
                            className="w-full rounded-lg border border-gray-300 p-2.5 text-sm"
                        />
                    </div>

                    {deleteError && <p className="text-sm text-red-600">{deleteError}</p>}

                    <div className="flex justify-end gap-2">
                        <button
                            type="button"
                            disabled={deleting}
                            onClick={() => setDeleteTarget(null)}
                            className="cursor-pointer rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                        >
                            Batal
                        </button>
                        <button
                            type="button"
                            disabled={deleting}
                            onClick={handleRequestDelete}
                            className="cursor-pointer rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
                        >
                            {deleting ? "Mengirim..." : "Kirim Pengajuan"}
                        </button>
                    </div>
                </Dialog>
            )}
        </div>
    );
};

export default History;