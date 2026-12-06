import { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { Icon } from "@iconify/react";
import { SidebarCashier } from "../../components";
import { useAuth } from "../../context/AuthContext";
import { db } from "../../db/offlineDb";
import { syncPendingOrders, type SyncResult } from "../../services/offlineSync";
import { getProducts } from "../../services/products";
import { createPosOrder } from "../../services/orders";
import { toApiError } from "../../services/api";
import { CATEGORIES, categoryLabel, formatDate, formatRupiah } from "../../utils/format";

interface MenuItem {
    id: string;
    name: string;
    price: number;
    category: string;
    image: string;
}

interface CartItem {
    id: string;
    name: string;
    price: number;
    qty: number;
}

const unsplash = (id: string) =>
    `https://images.unsplash.com/${id}?auto=format&fit=crop&w=400&q=80`;

const FALLBACK_IMAGE = unsplash("photo-1509042239860-f550ce710b93");

type PaymentMethod = "Tunai" | "QRIS" | "Transfer";

const PAYMENT_MAP: Record<PaymentMethod, "tunai" | "qris" | "transfer"> = {
    Tunai: "tunai",
    QRIS: "qris",
    Transfer: "transfer",
};

interface Receipt {
    number: string;
    date: string;
    method: PaymentMethod;
    cashier: string;
    items: CartItem[];
    total: number;
    paid: number;
    change: number;
}

const KEYPAD = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "x"];

const ReceiptRow = ({ label, value }: { label: string; value: string }) => (
    <div className="flex justify-between">
        <p>{label}</p>
        <p>{value}</p>
    </div>
);

const Cashier = () => {
    const { user } = useAuth();

    const [menu, setMenu] = useState<MenuItem[]>([]);
    const [menuLoading, setMenuLoading] = useState(true);
    const [menuError, setMenuError] = useState("");

    const [search, setSearch] = useState("");
    const [activeCategory, setActiveCategory] = useState("Semua");
    const [cart, setCart] = useState<CartItem[]>([]);

    // Payment
    const [showPayment, setShowPayment] = useState(false);
    const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("Tunai");
    const [cashReceived, setCashReceived] = useState("");
    const [receipt, setReceipt] = useState<Receipt | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [submitError, setSubmitError] = useState("");

    // Offline-first & Auto-sync
    const [isOnline, setIsOnline] = useState<boolean>(() => navigator.onLine);
    const [pendingCount, setPendingCount] = useState(0);
    const [syncNotice, setSyncNotice] = useState("");

    const refreshPendingCount = useCallback(async () => {
        try {
            const count = await db.pendingOrders.count();
            setPendingCount(count);
        } catch {
            // Abaikan error IndexedDB
        }
    }, []);

    const handleSyncResult = useCallback(
        (result: SyncResult) => {
            void refreshPendingCount();
            if (result.authExpired) {
                setSyncNotice("Sesi login kedaluwarsa saat offline. Silakan login ulang untuk melanjutkan sync.");
            } else if (result.permanentErrors.length > 0) {
                setSyncNotice(
                    `${result.permanentErrors.length} transaksi gagal validasi saat sync: ${result.permanentErrors[0].message}`,
                );
            } else if (result.syncedCount > 0) {
                setSyncNotice("");
            }
        },
        [refreshPendingCount],
    );

    useEffect(() => {
        void refreshPendingCount();
        if (navigator.onLine) {
            void syncPendingOrders(handleSyncResult);
        }

        const onOnline = () => {
            setIsOnline(true);
            void syncPendingOrders(handleSyncResult);
        };
        const onOffline = () => {
            setIsOnline(false);
        };

        window.addEventListener("online", onOnline);
        window.addEventListener("offline", onOffline);
        return () => {
            window.removeEventListener("online", onOnline);
            window.removeEventListener("offline", onOffline);
        };
    }, [handleSyncResult, refreshPendingCount]);

    useEffect(() => {
        let active = true;

        const load = async () => {
            setMenuLoading(true);
            setMenuError("");

            if (navigator.onLine) {
                try {
                    const response = await getProducts({ page: 1, limit: 100 });
                    if (!active) return;
                    const mapped: MenuItem[] = response.data
                        .filter((product) => product.is_active)
                        .map((product) => ({
                            id: product._id,
                            name: product.name,
                            price: product.selling_price,
                            category: product.category,
                            image: product.image_url ?? FALLBACK_IMAGE,
                        }));
                    setMenu(mapped);

                    try {
                        await db.products.clear();
                        await db.products.bulkPut(mapped);
                    } catch {
                        // Abaikan error cache IndexedDB
                    }

                    if (active) setMenuLoading(false);
                    return;
                } catch (err) {
                    // Jika gagal karena jaringan, fallback ke cache lokal
                    if (axios.isAxiosError(err) && err.response) {
                        if (active) {
                            setMenuError(toApiError(err).message);
                            setMenuLoading(false);
                        }
                        return;
                    }
                }
            }

            // Offline atau network error -> baca dari IndexedDB
            try {
                const cached = await db.products.toArray();
                if (!active) return;
                if (cached.length > 0) {
                    setMenu(cached);
                } else {
                    setMenuError("Mode offline aktif dan cache menu masih kosong.");
                }
            } catch {
                if (active) setMenuError("Gagal memuat cache menu lokal.");
            } finally {
                if (active) setMenuLoading(false);
            }
        };

        load();
        return () => {
            active = false;
        };
    }, []);

    const categories = useMemo(() => {
        const preferred = CATEGORIES.filter((category) => menu.some((item) => item.category === category));
        const extras = Array.from(new Set(menu.map((item) => item.category))).filter(
            (category) => !preferred.includes(category as (typeof CATEGORIES)[number]),
        );
        return ["Semua", ...preferred, ...extras];
    }, [menu]);

    const filteredMenu = menu.filter(
        (item) =>
            (activeCategory === "Semua" || item.category === activeCategory) &&
            item.name.toLowerCase().includes(search.toLowerCase()),
    );

    const totalItems = cart.reduce((sum, item) => sum + item.qty, 0);
    const totalPrice = cart.reduce((sum, item) => sum + item.price * item.qty, 0);

    const paid = paymentMethod === "Tunai" ? Number(cashReceived || 0) : totalPrice;
    const change = Math.max(paid - totalPrice, 0);
    const canSubmit = paid >= totalPrice && cart.length > 0;

    const addToCart = (menuItem: MenuItem) => {
        setCart((prev) => {
            const exist = prev.find((item) => item.id === menuItem.id);
            if (exist) {
                return prev.map((item) =>
                    item.id === menuItem.id ? { ...item, qty: item.qty + 1 } : item,
                );
            }
            return [...prev, { id: menuItem.id, name: menuItem.name, price: menuItem.price, qty: 1 }];
        });
    };

    const changeQty = (id: string, delta: number) => {
        setCart((prev) =>
            prev
                .map((item) => (item.id === id ? { ...item, qty: item.qty + delta } : item))
                .filter((item) => item.qty > 0),
        );
    };

    const clearCart = () => setCart([]);

    const openPayment = () => {
        setPaymentMethod("Tunai");
        setCashReceived("");
        setSubmitError("");
        setShowPayment(true);
    };

    const handleKeypad = (key: string) => {
        if (key === "C") return setCashReceived("");
        if (key === "x") return setCashReceived((prev) => prev.slice(0, -1));
        setCashReceived((prev) => {
            if (prev === "" && key === "0") return prev;
            if (prev.length >= 9) return prev;
            return prev + key;
        });
    };

    const saveOfflineOrder = async (offlineId: string, transactionTime: string) => {
        const tempNumber = `OFF-${offlineId.slice(0, 6).toUpperCase()}`;
        try {
            await db.pendingOrders.add({
                offline_id: offlineId,
                transaction_time: transactionTime,
                cashier_name: user?.name ?? "Kasir",
                items: cart.map((item) => ({
                    product_id: item.id,
                    name: item.name,
                    price: item.price,
                    qty: item.qty,
                })),
                total: totalPrice,
                paid,
                change: Math.max(paid - totalPrice, 0),
                payment_method: PAYMENT_MAP[paymentMethod],
                payment_label: paymentMethod,
                status: "pending",
            });
            await refreshPendingCount();
        } catch {
            setSubmitError("Gagal menyimpan transaksi ke antrean lokal.");
            return;
        }

        setReceipt({
            number: tempNumber,
            date: formatDate(transactionTime),
            method: paymentMethod,
            cashier: user?.name ?? "Kasir",
            items: cart,
            total: totalPrice,
            paid,
            change: Math.max(paid - totalPrice, 0),
        });
        setShowPayment(false);
    };

    const handleSubmit = async () => {
        if (!canSubmit || submitting) return;

        setSubmitting(true);
        setSubmitError("");

        const offlineId = crypto.randomUUID();
        const transactionTime = new Date().toISOString();

        if (!navigator.onLine) {
            await saveOfflineOrder(offlineId, transactionTime);
            setSubmitting(false);
            return;
        }

        try {
            const response = await createPosOrder({
                items: cart.map((item) => ({ product_id: item.id, qty: item.qty })),
                payment_method: PAYMENT_MAP[paymentMethod],
                offline_id: offlineId,
                transaction_time: transactionTime,
            });

            const order = response.data;
            const orderTotal = order.total ?? totalPrice;

            setReceipt({
                number: order.transaction_id,
                date: formatDate(order.transaction_time),
                method: paymentMethod,
                cashier: user?.name ?? "Kasir",
                items: cart,
                total: orderTotal,
                paid,
                change: Math.max(paid - orderTotal, 0),
            });
            setShowPayment(false);
        } catch (err: unknown) {
            if (axios.isAxiosError(err) && !err.response) {
                await saveOfflineOrder(offlineId, transactionTime);
            } else {
                setSubmitError(toApiError(err).message);
            }
        } finally {
            setSubmitting(false);
        }
    };

    const closeReceipt = () => {
        setReceipt(null);
        clearCart();
    };

    return (
        <div className="flex min-h-dvh">
            {/* Sidebar */}
            <SidebarCashier page={1} />

            {/* Menu */}
            <main className="px-7 py-5 space-y-5 w-full h-screen overflow-y-auto">
                {/* Status Koneksi & Antrean Sync */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                        <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
                                isOnline
                                    ? "bg-emerald-100 text-emerald-700"
                                    : "bg-amber-100 text-amber-800"
                            }`}
                        >
                            <span>●</span>
                            {isOnline ? "Online" : "Mode Offline"}
                        </span>

                        {pendingCount > 0 && (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-100 px-3 py-1 text-xs font-medium text-blue-700">
                                {pendingCount} transaksi menunggu sync
                            </span>
                        )}
                    </div>

                    {syncNotice && (
                        <p className="text-xs font-medium text-red-600">{syncNotice}</p>
                    )}
                </div>

                {/* Search Bar & Kategori */}
                <div className="flex items-center gap-3">
                    <div className="bg-gray-300/30 flex items-center gap-2 rounded-lg flex-1">
                        <Icon
                            icon="lucide:search"
                            className="text-gray-500 ml-3"
                            width={16}
                            height={16}
                        />

                        <input
                            type="search"
                            placeholder="Search"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className="py-2 pr-3 text-sm outline-none w-full bg-transparent"
                        />
                    </div>

                    <div className="flex flex-wrap gap-2">
                        {categories.map((category) => (
                            <button
                                key={category}
                                onClick={() => setActiveCategory(category)}
                                className={`cursor-pointer px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                                    activeCategory === category
                                        ? "bg-blue-600 text-white"
                                        : "bg-gray-300/50 text-gray-600 hover:bg-gray-300"
                                }`}
                            >
                                {category === "Semua" ? category : categoryLabel(category)}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Daftar Menu */}
                {menuLoading ? (
                    <div className="flex items-center justify-center py-16 text-gray-500">
                        <Icon icon="svg-spinners:ring-resolver" className="mr-3 text-2xl text-blue-600" />
                        Memuat menu...
                    </div>
                ) : menuError ? (
                    <div className="flex flex-col items-center gap-3 py-16 text-center">
                        <p className="text-red-600">{menuError}</p>
                        <button
                            type="button"
                            onClick={() => window.location.reload()}
                            className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700"
                        >
                            Muat ulang
                        </button>
                    </div>
                ) : filteredMenu.length > 0 ? (
                    <div className="grid grid-cols-4 gap-5">
                        {filteredMenu.map((item) => (
                            <button
                                key={item.id}
                                onClick={() => addToCart(item)}
                                className="cursor-pointer text-left rounded-lg border border-gray-300 overflow-hidden bg-white hover:border-blue-600 transition-colors"
                            >
                                <img
                                    src={item.image}
                                    alt={item.name}
                                    onError={(e) => {
                                        e.currentTarget.src = FALLBACK_IMAGE;
                                    }}
                                    className="w-full aspect-7/5 object-cover"
                                />
                                <div className="px-3 py-2">
                                    <p className="text-lg font-semibold">{item.name}</p>
                                    <p className="text-gray-600">{formatRupiah(item.price)}</p>
                                </div>
                            </button>
                        ))}
                    </div>
                ) : (
                    <p className="text-center text-gray-500 py-10">Menu tidak ditemukan</p>
                )}
            </main>

            <div className="bg-gray-300 w-0.5 self-stretch"></div>

            {/* Detail */}
            <div className="w-1/3 shrink-0 h-screen flex flex-col">
                <div className="flex items-center justify-between px-7 py-5 border-b border-gray-300">
                    <div>
                        <p className="text-2xl font-semibold">Detail Pesanan</p>
                        <p className="font-medium text-gray-600">{totalItems} item terpilih</p>
                    </div>
                    <button
                        onClick={clearCart}
                        className="cursor-pointer text-red-600 flex gap-2 items-center"
                    >
                        <Icon className="text-xl" icon="ant-design:clear-outlined" /> Clear
                    </button>
                </div>

                <div className="flex-1 px-7 py-5 space-y-3 overflow-y-auto">
                    {cart.length === 0 ? (
                        <p className="py-10 text-center text-gray-500">Belum ada item dipilih</p>
                    ) : (
                        cart.map((item) => (
                            <div
                                key={item.id}
                                className="px-4 py-2 rounded-lg border border-gray-300 flex justify-between items-center"
                            >
                                <div>
                                    <p className="text-lg font-semibold">{item.name}</p>
                                    <p className="text-gray-600">{formatRupiah(item.price)}</p>
                                </div>
                                <div className="flex items-center gap-5">
                                    <div className="flex items-center rounded-sm border border-gray-300 w-fit">
                                        <button
                                            onClick={() => changeQty(item.id, -1)}
                                            className="cursor-pointer px-3 py-1"
                                        >
                                            -
                                        </button>
                                        <p>{item.qty}</p>
                                        <button
                                            onClick={() => changeQty(item.id, 1)}
                                            className="cursor-pointer px-3 py-1"
                                        >
                                            +
                                        </button>
                                    </div>
                                    <p className="text-lg font-semibold">
                                        {formatRupiah(item.price * item.qty)}
                                    </p>
                                </div>
                            </div>
                        ))
                    )}
                </div>

                {/* Total & Pay */}
                <div className="px-7 py-5 border-t border-gray-300 space-y-3">
                    <div className="flex items-center justify-between">
                        <p className="text-lg font-semibold">Total Tagihan</p>
                        <p className="text-lg font-semibold text-blue-600">
                            {formatRupiah(totalPrice)}
                        </p>
                    </div>
                    <button
                        onClick={openPayment}
                        disabled={cart.length === 0}
                        className="cursor-pointer w-full bg-blue-600 text-white py-2 rounded-lg flex items-center justify-center gap-2 font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        <Icon icon="lucide:wallet" className="text-xl" />
                        Pay Now
                    </button>
                </div>
            </div>

            {/* Modal Transaksi */}
            {showPayment && (
                <div onClick={() => setShowPayment(false)} className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center">
                    <div onClick={(e) => e.stopPropagation()} className="flex w-190 rounded-xl overflow-hidden">
                        {/* Kiri: ringkasan */}
                        <div className="w-100 bg-slate-800 text-white px-8 py-8 flex flex-col justify-between">
                            <div className="space-y-4">
                                <p className="text-2xl font-semibold">Transaksi</p>
                                <div className="space-y-1">
                                    <div className="flex justify-between">
                                        <p>Total item dipilih</p>
                                        <p>{totalItems}</p>
                                    </div>
                                    <div className="flex justify-between">
                                        <p>Total tagihan</p>
                                        <p>{formatRupiah(totalPrice)}</p>
                                    </div>
                                </div>
                            </div>
                            <div>
                                <p>Kembalian</p>
                                <p className="text-3xl font-semibold">{formatRupiah(change)}</p>
                            </div>
                        </div>

                        {/* Kanan: metode & keypad */}
                        <div className="flex-1 bg-white px-8 py-8 space-y-3">
                            <p className="text-2xl font-semibold">Pilih metode pembayaran</p>

                            <div className="grid grid-cols-3 gap-2">
                                {(["Tunai", "QRIS", "Transfer"] as PaymentMethod[]).map((method) => (
                                    <button
                                        key={method}
                                        onClick={() => setPaymentMethod(method)}
                                        className={`cursor-pointer flex items-center justify-center gap-2 py-2 rounded-lg border ${
                                            paymentMethod === method
                                                ? "border-blue-600 bg-blue-50 text-blue-600"
                                                : "border-gray-700 text-gray-700"
                                        }`}
                                    >
                                        <Icon
                                            icon={
                                                method === "Tunai"
                                                    ? "lucide:banknote"
                                                    : method === "QRIS"
                                                      ? "lucide:qr-code"
                                                      : "lucide:building-2"
                                            }
                                            className="text-xl"
                                        />
                                        {method}
                                    </button>
                                ))}
                            </div>

                            <div className="border border-gray-300 rounded-lg px-3 py-2">
                                <p className="text-gray-600">Uang diterima</p>
                                <p className="text-2xl font-semibold text-right">{formatRupiah(paid)}</p>
                            </div>

                            <div className="grid grid-cols-3 gap-2">
                                {KEYPAD.map((key) => (
                                    <button
                                        key={key}
                                        onClick={() => handleKeypad(key)}
                                        disabled={paymentMethod !== "Tunai"}
                                        className={`cursor-pointer h-20 rounded-lg border text-2xl disabled:opacity-50 disabled:cursor-not-allowed ${
                                            key === "C"
                                                ? "bg-red-600 border-red-600 text-white"
                                                : key === "x"
                                                ? "bg-amber-500 border-amber-500 text-white"
                                                : "border-gray-300"
                                        }`}
                                    >
                                        {key}
                                    </button>
                                ))}
                            </div>

                            {submitError && (
                                <p className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600">{submitError}</p>
                            )}

                            <button
                                onClick={handleSubmit}
                                disabled={!canSubmit || submitting}
                                className="cursor-pointer w-full bg-blue-600 text-white py-2 rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {submitting ? "Memproses..." : "Submit"}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal Struk */}
            {receipt && (
                <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center">
                    <div className="w-100 space-y-3">
                        {/* Tambahkan id="printable-receipt" di div utama struk */}
                        <div id="printable-receipt" className="bg-white rounded-xl px-8 py-8 text-lg">
                            <div className="text-center space-y-1 pb-5 border-b border-gray-300">
                                <p className="text-2xl font-semibold">Indo Cafe</p>
                                <p className="text-gray-600 text-base">Jl. raya cafe No.88 Denpasar</p>
                                <p className="text-gray-600 text-base">Tlp: (021) 123-4567</p>
                            </div>

                            <div className="py-5 border-b border-gray-300">
                                <ReceiptRow label="Nomor Struk" value={receipt.number} />
                                <ReceiptRow label="Tanggal" value={receipt.date} />
                                <ReceiptRow label="Metode Bayar" value={receipt.method} />
                                <ReceiptRow label="Kasir" value={receipt.cashier} />
                            </div>

                            <div className="py-5 border-b border-gray-300">
                                {receipt.items.map((item) => (
                                    <ReceiptRow
                                        key={item.id}
                                        label={`${item.name} x${item.qty}`}
                                        value={formatRupiah(item.price * item.qty)}
                                    />
                                ))}
                            </div>

                            <div className="py-4 border-b border-gray-300">
                                <ReceiptRow label="Total" value={formatRupiah(receipt.total)} />
                            </div>

                            <div className="py-4 border-b border-gray-300">
                                <ReceiptRow label="Bayar" value={formatRupiah(receipt.paid)} />
                                <ReceiptRow label="Kembali" value={formatRupiah(receipt.change)} />
                            </div>

                            <p className="text-center text-gray-600 text-base pt-5">
                                Terima kasih atas kunjungan Anda!
                            </p>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                            <button
                                onClick={closeReceipt}
                                className="cursor-pointer bg-white py-2 rounded-lg"
                            >
                                Close
                            </button>
                            <button
                                onClick={() => window.print()}
                                className="cursor-pointer bg-blue-600 text-white py-2 rounded-lg hover:bg-blue-700"
                            >
                                Print
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}

export default Cashier;
