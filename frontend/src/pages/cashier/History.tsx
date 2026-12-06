import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { EmptyState, ErrorState, LoadingState, SidebarCashier, Table } from "../../components";
import type { TableColumn } from "../../components";
import { db, type PendingOrder } from "../../db/offlineDb";
import { getTodayOrders } from "../../services/orders";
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
    <div className="flex justify-between">
        <p>{label}</p>
        <p>{value}</p>
    </div>
);

const TransactionDetail = ({ order, onClose }: { order: Order; onClose: () => void }) => {
    const totalQty = order.items.reduce((sum, item) => sum + item.qty, 0);

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
            <div onClick={(event) => event.stopPropagation()} className="w-100 space-y-3">
                {/* Area yang akan dicetak */}
                <div id="printable-receipt" className="max-h-[80vh] overflow-y-auto rounded-xl bg-white px-8 py-8 text-lg">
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
                        className="cursor-pointer bg-white py-2 rounded-lg hover:bg-gray-100"
                    >
                        Close
                    </button>
                    <button
                        type="button"
                        onClick={() => window.print()}
                        className="cursor-pointer bg-blue-600 text-white py-2 rounded-lg hover:bg-blue-700"
                    >
                        Print
                    </button>
                </div>
            </div>
        </div>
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
    const [orders, setOrders] = useState<Order[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [reloadKey, setReloadKey] = useState(0);
    const [selected, setSelected] = useState<Order | null>(null);
    const [summary, setSummary] = useState({ transactions: 0, omzet: 0 });

    useEffect(() => {
        let active = true;

        const load = async () => {
            setLoading(true);
            setError("");

            let localPending: PendingOrder[] = [];
            try {
                localPending = await db.pendingOrders.toArray();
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

    const columns: TableColumn<Transaction>[] = [
        { key: "receiptNo", header: "Nomor Struk" },
        { key: "date", header: "Tanggal" },
        { key: "paymentMethod", header: "Metode Bayar" },
        { key: "itemCount", header: "Jumlah Item" },
        {
            key: "total",
            header: "Total Tagihan",
            render: (row) => formatRupiah(row.total),
        },
        {
            key: "action",
            header: "Aksi",
            render: (row) => (
                <button
                    type="button"
                    onClick={() => setSelected(row.order)}
                    aria-label="Cetak struk"
                    className="cursor-pointer text-blue-600"
                >
                    <svg viewBox="0 0 24 24" className="size-4" fill="currentColor">
                        <path d="M19 8H5a3 3 0 0 0-3 3v6h4v4h12v-4h4v-6a3 3 0 0 0-3-3zm-3 11H8v-5h8v5zm3-7a1 1 0 1 1 0-2 1 1 0 0 1 0 2zM18 3H6v4h12V3z" />
                    </svg>
                </button>
            ),
        },
    ];

    return (
        <div className="flex">
            {/* Sidebar */}
            <SidebarCashier page={2} />

            {/* Content */}
            <main className="w-full px-7 py-5 space-y-5">
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                        <h1 className="text-xl font-semibold">Riwayat</h1>
                        <p className="text-sm text-gray-500">Transaksi POS hari ini</p>
                    </div>
                    <div className="text-sm text-gray-600">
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
        </div>
    );
};

export default History;