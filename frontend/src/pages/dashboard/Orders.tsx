import { useEffect, useMemo, useState } from "react";
import { EmptyState, ErrorState, Header, LoadingState, Sidebar, Table } from "../../components";
import type { TableColumn } from "../../components";
import { getOrders } from "../../services/orders";
import { toApiError } from "../../services/api";
import type { Order, Pagination } from "../../services/types";
import { formatDate, formatRupiah } from "../../utils/format";

type OrderRow = {
    id: string;
    orderId: string;
    date: string;
    product: string;
    category: string;
    qty: number;
    total: number;
};

type OrderDetail = { order: Order; totalQty: number };

const PAGE_SIZE = 10;

const EyeIcon = () => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
        <circle cx="12" cy="12" r="3" />
    </svg>
);

const Orders = () => {
    const [hide, setHide] = useState(false);
    const [page, setPage] = useState(1);
    const [startDate, setStartDate] = useState("");
    const [endDate, setEndDate] = useState("");
    const [draftStart, setDraftStart] = useState("");
    const [draftEnd, setDraftEnd] = useState("");

    const [orders, setOrders] = useState<Order[]>([]);
    const [pagination, setPagination] = useState<Pagination | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [filterError, setFilterError] = useState("");
    const [reloadKey, setReloadKey] = useState(0);
    const [detail, setDetail] = useState<OrderDetail | null>(null);

    const handleClick = () => {
        setHide(!hide);
    };

    useEffect(() => {
        let active = true;

        const load = async () => {
            setLoading(true);
            setError("");
            try {
                const response = await getOrders({
                    page,
                    limit: PAGE_SIZE,
                    start_date: startDate || undefined,
                    end_date: endDate || undefined,
                });
                if (!active) return;
                setOrders(response.data);
                setPagination(response.pagination);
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
    }, [page, startDate, endDate, reloadKey]);

    const rows = useMemo<OrderRow[]>(
        () =>
            orders.map((order) => {
                const totalQty = order.items.reduce((sum, item) => sum + item.qty, 0);
                const products = order.items.map((item) => `${item.product_name} x${item.qty}`);
                const categories = Array.from(new Set(order.items.map((item) => item.category)));

                return {
                    id: order._id,
                    orderId: order.transaction_id,
                    date: formatDate(order.transaction_time),
                    product:
                        products.length > 2
                            ? `${products.slice(0, 2).join(", ")} +${products.length - 2} lainnya`
                            : products.join(", "),
                    category: categories.join(" / "),
                    qty: totalQty,
                    total: order.total,
                };
            }),
        [orders],
    );

    const openDetail = (id: string) => {
        const order = orders.find((item) => item._id === id);
        if (!order) return;
        setDetail({
            order,
            totalQty: order.items.reduce((sum, item) => sum + item.qty, 0),
        });
    };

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
        setFilterError("");
        setDraftStart("");
        setDraftEnd("");
        setStartDate("");
        setEndDate("");
        setPage(1);
    };

    const columns: TableColumn<OrderRow>[] = [
        { key: "orderId", header: "Order #" },
        { key: "date", header: "Tanggal" },
        { key: "product", header: "Produk" },
        { key: "category", header: "Kategori" },
        { key: "qty", header: "Jumlah" },
        { key: "total", header: "Total", render: (row) => formatRupiah(row.total) },
        {
            key: "action",
            header: "Aksi",
            align: "center",
            render: (row) => (
                <button
                    type="button"
                    aria-label={`Lihat detail ${row.orderId}`}
                    className="cursor-pointer text-blue-600"
                    onClick={() => openDetail(row.id)}
                >
                    <EyeIcon />
                </button>
            ),
        },
    ];

    const totalData = pagination?.total_items ?? 0;
    const totalPages = pagination?.total_pages ?? 1;
    const pageSize = pagination?.limit ?? PAGE_SIZE;

    return (
        <div className="flex">
            {/* Sidebar */}
            <Sidebar hide={hide} page={3} />

            <div className="w-full min-w-0">
                {/* Header */}
                <Header hide={hide} handleClick={handleClick} />

                <main className="p-6 space-y-5">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                        <h1 className="text-xl font-semibold">History</h1>
                        <div className="flex flex-wrap items-center gap-2">
                            <input
                                type="date"
                                value={draftStart}
                                onChange={(event) => setDraftStart(event.target.value)}
                                className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-600"
                            />
                            <span className="text-gray-500">s/d</span>
                            <input
                                type="date"
                                value={draftEnd}
                                onChange={(event) => setDraftEnd(event.target.value)}
                                className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-600"
                            />
                            <button
                                type="button"
                                onClick={applyFilter}
                                className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700"
                            >
                                Terapkan
                            </button>
                            <button
                                type="button"
                                onClick={resetFilter}
                                className="cursor-pointer rounded-lg border border-gray-300 px-4 py-2 text-sm hover:bg-gray-100"
                            >
                                Reset
                            </button>
                        </div>
                    </div>

                    {filterError && <p className="text-sm text-red-600">{filterError}</p>}

                    {loading ? (
                        <LoadingState label="Memuat riwayat pesanan..." />
                    ) : error ? (
                        <ErrorState message={error} onRetry={() => setReloadKey((key) => key + 1)} />
                    ) : orders.length === 0 ? (
                        <EmptyState message="Belum ada pesanan pada rentang tanggal ini" />
                    ) : (
                        <Table<OrderRow>
                            columns={columns}
                            data={rows}
                            totalData={totalData}
                            totalPages={totalPages}
                            page={page}
                            pageSize={pageSize}
                            onPageChange={setPage}
                            rowKey={(row) => row.id}
                        />
                    )}
                </main>
            </div>

            {detail && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
                    onClick={() => setDetail(null)}
                >
                    <div
                        onClick={(event) => event.stopPropagation()}
                        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 space-y-4"
                    >
                        <div className="flex items-center justify-between">
                            <h2 className="text-xl font-semibold">{detail.order.transaction_id}</h2>
                            <button
                                type="button"
                                onClick={() => setDetail(null)}
                                className="cursor-pointer text-gray-500"
                                aria-label="Tutup"
                            >
                                &times;
                            </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-sm text-gray-600">
                            <p>Tanggal: {formatDate(detail.order.transaction_time)}</p>
                            <p>Metode: {detail.order.payment_method}</p>
                            <p>Sumber: {detail.order.source}</p>
                            <p>Total item: {detail.totalQty}</p>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full min-w-100 text-sm">
                                <thead>
                                    <tr className="border-b border-gray-200 text-left">
                                        <th className="py-2 pr-4 font-semibold">Produk</th>
                                        <th className="py-2 pr-4 font-semibold">Kategori</th>
                                        <th className="py-2 pr-4 font-semibold">Qty</th>
                                        <th className="py-2 pr-4 font-semibold">Harga</th>
                                        <th className="py-2 font-semibold">Subtotal</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {detail.order.items.map((item, index) => (
                                        <tr key={`${item.product_id}-${index}`} className="border-b border-gray-100">
                                            <td className="py-2 pr-4">{item.product_name}</td>
                                            <td className="py-2 pr-4">{item.category}</td>
                                            <td className="py-2 pr-4">{item.qty}</td>
                                            <td className="py-2 pr-4">{formatRupiah(item.price_at_sale)}</td>
                                            <td className="py-2">{formatRupiah(item.price_at_sale * item.qty)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        <p className="text-right text-lg font-semibold">
                            Total: {formatRupiah(detail.order.total)}
                        </p>
                    </div>
                </div>
            )}
        </div>
    );
};

export default Orders;
