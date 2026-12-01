import { useEffect, useMemo, useState } from "react";
import { EmptyState, ErrorState, LoadingState, SidebarCashier, Table } from "../../components";
import type { TableColumn } from "../../components";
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

const TransactionDetail = ({ order, onClose }: { order: Order; onClose: () => void }) => {
    const totalQty = order.items.reduce((sum, item) => sum + item.qty, 0);

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
            <div
                onClick={(event) => event.stopPropagation()}
                className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-8 text-lg"
            >
                <div className="flex items-center justify-between pb-4 border-b border-gray-300">
                    <p className="text-xl font-semibold">{order.transaction_id}</p>
                    <button type="button" onClick={onClose} className="cursor-pointer text-gray-500" aria-label="Tutup">
                        &times;
                    </button>
                </div>

                <div className="space-y-1 py-4 border-b border-gray-300">
                    <div className="flex justify-between"><p>Tanggal</p><p>{formatDate(order.transaction_time)}</p></div>
                    <div className="flex justify-between"><p>Metode Bayar</p><p>{order.payment_method}</p></div>
                    <div className="flex justify-between"><p>Jumlah Item</p><p>{totalQty}</p></div>
                </div>

                <div className="space-y-1 py-4 border-b border-gray-300">
                    {order.items.map((item, index) => (
                        <div key={`${item.product_id}-${index}`} className="flex justify-between">
                            <p>{item.product_name} x{item.qty}</p>
                            <p>{formatRupiah(item.price_at_sale * item.qty)}</p>
                        </div>
                    ))}
                </div>

                <div className="flex justify-between py-4 text-xl font-semibold">
                    <p>Total</p>
                    <p>{formatRupiah(order.total)}</p>
                </div>

                <button
                    type="button"
                    onClick={onClose}
                    className="w-full cursor-pointer rounded-lg bg-blue-600 py-2 text-white hover:bg-blue-700"
                >
                    Tutup
                </button>
            </div>
        </div>
    );
};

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
            try {
                const response = await getTodayOrders();
                if (!active) return;
                setOrders(response.data);
                setSummary({
                    transactions: response.total_transactions,
                    omzet: response.total_omzet,
                });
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
    )
}

export default History;
