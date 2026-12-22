import { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { Icon } from "@iconify/react";
import { Dialog, SidebarCashier } from "../../components";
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

const createOfflineId = (): string => {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    return `offline-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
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
    <div className="flex min-w-0 flex-wrap justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 break-words [overflow-wrap:anywhere]">{label}</p>
        <p className="min-w-0 break-words text-right [overflow-wrap:anywhere]">{value}</p>
    </div>
);

type CartPanelProps = {
    cart: CartItem[];
    totalItems: number;
    totalPrice: number;
    titleId: string;
    onClear: () => void;
    onChangeQty: (id: string, delta: number) => void;
    onPay: () => void;
    onClose?: () => void;
};

const CartPanel = ({ cart, totalItems, totalPrice, titleId, onClear, onChangeQty, onPay, onClose }: CartPanelProps) => (
    <div className="flex h-full min-h-0 flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-gray-300 px-4 py-4 sm:px-6">
            <div className="min-w-0">
                <h2 id={titleId} className="break-words text-lg font-semibold sm:text-xl">Detail Pesanan</h2>
                <p className="font-medium text-gray-600">{totalItems} item terpilih</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
                <button
                    type="button"
                    onClick={onClear}
                    disabled={cart.length === 0}
                    aria-label="Bersihkan keranjang"
                    className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                    <Icon className="text-xl" icon="ant-design:clear-outlined" aria-hidden="true" />
                    <span className="hidden sm:inline">Clear</span>
                </button>
                {onClose && (
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Tutup keranjang"
                        className="flex size-11 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100"
                    >
                        <Icon icon="lucide:x" className="text-xl" aria-hidden="true" />
                    </button>
                )}
            </div>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
            {cart.length === 0 ? (
                <p className="py-8 text-center text-gray-500">Belum ada item dipilih</p>
            ) : (
                cart.map((item) => (
                    <div
                        key={item.id}
                        className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-300 px-3 py-3"
                    >
                        <div className="min-w-0 flex-1">
                            <p className="break-words text-base font-semibold [overflow-wrap:anywhere]">{item.name}</p>
                            <p className="text-sm text-gray-600">{formatRupiah(item.price)}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 sm:gap-4">
                            <div className="flex items-center rounded-lg border border-gray-300">
                                <button
                                    type="button"
                                    aria-label={`Kurangi jumlah ${item.name}`}
                                    onClick={() => onChangeQty(item.id, -1)}
                                    className="flex size-11 items-center justify-center rounded-l-lg hover:bg-gray-100"
                                >
                                    -
                                </button>
                                <span className="min-w-8 text-center tabular-nums">{item.qty}</span>
                                <button
                                    type="button"
                                    aria-label={`Tambah jumlah ${item.name}`}
                                    onClick={() => onChangeQty(item.id, 1)}
                                    className="flex size-11 items-center justify-center rounded-r-lg hover:bg-gray-100"
                                >
                                    +
                                </button>
                            </div>
                            <p className="break-words text-right text-sm font-semibold [overflow-wrap:anywhere] sm:text-base">
                                {formatRupiah(item.price * item.qty)}
                            </p>
                        </div>
                    </div>
                ))
            )}
        </div>

        <div className="space-y-3 border-t border-gray-300 px-4 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-base font-semibold sm:text-lg">Total Tagihan</p>
                <p className="break-words text-right text-base font-semibold text-blue-600 [overflow-wrap:anywhere] sm:text-lg">
                    {formatRupiah(totalPrice)}
                </p>
            </div>
            <button
                type="button"
                onClick={onPay}
                disabled={cart.length === 0}
                className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-blue-600 py-2 font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
                <Icon icon="lucide:wallet" className="text-xl" aria-hidden="true" />
                Pay Now
            </button>
        </div>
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
    const [showMobileCart, setShowMobileCart] = useState(false);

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

    useEffect(() => {
        const media = window.matchMedia("(min-width: 1024px)");
        const closeCartOnDesktop = (event: MediaQueryListEvent) => {
            if (event.matches) setShowMobileCart(false);
        };
        media.addEventListener("change", closeCartOnDesktop);
        return () => media.removeEventListener("change", closeCartOnDesktop);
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
        setShowMobileCart(false);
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

        const offlineId = createOfflineId();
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
        <div className="mx-auto flex min-h-dvh min-w-0 w-full max-w-screen-2xl">
            {/* Sidebar */}
            <SidebarCashier page={1} />

            {/* Menu */}
            <main className="min-w-0 flex-1 space-y-4 px-4 pt-[calc(4.5rem+env(safe-area-inset-top))] pb-[calc(7rem+env(safe-area-inset-bottom))] sm:px-6 md:pt-5 md:pb-5 lg:h-dvh lg:space-y-5 lg:overflow-y-auto lg:px-7">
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
                        <p role="status" className="break-words text-xs font-medium text-red-600 [overflow-wrap:anywhere]">{syncNotice}</p>
                    )}
                </div>

                {/* Search Bar & Kategori */}
                <div className="flex min-w-0 flex-col gap-3 xl:flex-row">
                    <div className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg bg-gray-300/30">
                        <Icon
                            icon="lucide:search"
                            className="text-gray-500 ml-3"
                            width={16}
                            height={16}
                        />

                        <input
                            type="search"
                            aria-label="Cari menu"
                            placeholder="Search"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className="min-h-11 w-full min-w-0 bg-transparent py-2 pr-3 text-base outline-none"
                        />
                    </div>

                    <div className="flex max-w-full flex-wrap gap-2">
                        {categories.map((category) => (
                            <button
                                type="button"
                                key={category}
                                onClick={() => setActiveCategory(category)}
                                className={`min-h-11 cursor-pointer rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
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
                    <div className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4 xl:gap-5">
                        {filteredMenu.map((item) => (
                            <button
                                type="button"
                                key={item.id}
                                onClick={() => addToCart(item)}
                                aria-label={`Tambah ${item.name} ke pesanan`}
                                className="min-w-0 cursor-pointer overflow-hidden rounded-lg border border-gray-300 bg-white text-left transition-colors hover:border-blue-600"
                            >
                                <img
                                    src={item.image}
                                    alt={item.name}
                                    onError={(e) => {
                                        if (e.currentTarget.getAttribute("src") === FALLBACK_IMAGE) {
                                            e.currentTarget.style.visibility = "hidden";
                                        } else {
                                            e.currentTarget.src = FALLBACK_IMAGE;
                                        }
                                    }}
                                    loading="lazy"
                                    decoding="async"
                                    className="aspect-7/5 w-full object-cover"
                                />
                                <div className="min-w-0 px-3 py-2">
                                    <p className="break-words text-base font-semibold [overflow-wrap:anywhere] sm:text-lg">{item.name}</p>
                                    <p className="break-words text-sm text-gray-600 [overflow-wrap:anywhere] sm:text-base">{formatRupiah(item.price)}</p>
                                </div>
                            </button>
                        ))}
                    </div>
                ) : (
                    <p className="text-center text-gray-500 py-10">Menu tidak ditemukan</p>
                )}
            </main>

            <aside className="sticky top-0 hidden h-dvh w-[min(32rem,34vw)] shrink-0 flex-col border-l border-gray-300 bg-white lg:flex">
                <CartPanel
                    cart={cart}
                    totalItems={totalItems}
                    totalPrice={totalPrice}
                    titleId="desktop-cart-title"
                    onClear={clearCart}
                    onChangeQty={changeQty}
                    onPay={openPayment}
                />
            </aside>

            <div className="fixed inset-x-0 bottom-0 z-20 border-t border-gray-300 bg-white px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(0,0,0,0.08)] lg:hidden">
                <button
                    type="button"
                    onClick={() => setShowMobileCart(true)}
                    disabled={cart.length === 0}
                    aria-label={`Buka keranjang, ${totalItems} item, total ${formatRupiah(totalPrice)}`}
                    className="flex min-h-12 w-full items-center justify-between gap-3 rounded-lg bg-blue-600 px-4 py-2 text-left font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                    <span className="min-w-0 break-words">{totalItems} item - Lihat keranjang</span>
                    <span className="shrink-0">{formatRupiah(totalPrice)}</span>
                </button>
            </div>

            <Dialog
                open={showMobileCart}
                onClose={() => setShowMobileCart(false)}
                labelledBy="mobile-cart-title"
                placement="bottom"
                className="h-[min(85dvh,48rem)] w-full max-w-lg overflow-hidden rounded-t-2xl bg-white md:rounded-2xl"
            >
                <CartPanel
                    cart={cart}
                    totalItems={totalItems}
                    totalPrice={totalPrice}
                    titleId="mobile-cart-title"
                    onClear={clearCart}
                    onChangeQty={changeQty}
                    onPay={openPayment}
                    onClose={() => setShowMobileCart(false)}
                />
            </Dialog>

            {/* Modal Transaksi */}
            {showPayment && (
                <Dialog
                    open={showPayment}
                    onClose={() => setShowPayment(false)}
                    labelledBy="payment-dialog-title"
                    className="w-full max-w-3xl rounded-xl bg-white"
                >
                    <div className="grid min-w-0 grid-cols-1 md:grid-cols-[minmax(12rem,0.8fr)_minmax(0,1.2fr)]">
                        {/* Kiri: ringkasan */}
                        <section className="flex flex-col justify-between gap-5 bg-slate-800 px-4 py-4 text-white sm:px-6 sm:py-6 md:px-8 md:py-8">
                            <div className="space-y-4">
                                <h2 id="payment-dialog-title" className="text-xl font-semibold sm:text-2xl">Transaksi</h2>
                                <div className="space-y-1">
                                    <div className="flex flex-wrap justify-between gap-2">
                                        <p>Total item dipilih</p>
                                        <p>{totalItems}</p>
                                    </div>
                                    <div className="flex flex-wrap justify-between gap-2">
                                        <p>Total tagihan</p>
                                        <p className="break-words [overflow-wrap:anywhere]">{formatRupiah(totalPrice)}</p>
                                    </div>
                                </div>
                            </div>
                            <div>
                                <p>Kembalian</p>
                                <p className="break-words text-2xl font-semibold [overflow-wrap:anywhere] sm:text-3xl">{formatRupiah(change)}</p>
                            </div>
                        </section>

                        {/* Kanan: metode & keypad */}
                        <section className="min-w-0 space-y-3 bg-white px-4 py-4 sm:px-6 sm:py-6 md:px-8 md:py-8">
                            <h3 className="text-lg font-semibold sm:text-2xl">Pilih metode pembayaran</h3>

                            <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                                {(["Tunai", "QRIS", "Transfer"] as PaymentMethod[]).map((method) => (
                                    <button
                                        type="button"
                                        key={method}
                                        onClick={() => setPaymentMethod(method)}
                                        aria-pressed={paymentMethod === method}
                                        className={`flex min-h-14 min-w-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border px-1 py-2 text-xs sm:flex-row sm:gap-2 sm:px-2 sm:text-sm ${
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

                            <div className="min-w-0 rounded-lg border border-gray-300 px-3 py-2">
                                <p className="text-gray-600">Uang diterima</p>
                                <p className="break-words text-right text-xl font-semibold [overflow-wrap:anywhere] sm:text-2xl">{formatRupiah(paid)}</p>
                            </div>

                            <div className="grid grid-cols-3 gap-2">
                                {KEYPAD.map((key) => (
                                    <button
                                        type="button"
                                        key={key}
                                        onClick={() => handleKeypad(key)}
                                        disabled={paymentMethod !== "Tunai"}
                                        aria-label={key === "x" ? "Hapus digit terakhir" : key === "C" ? "Hapus nominal" : key}
                                        className={`min-h-11 h-12 cursor-pointer rounded-lg border text-xl disabled:cursor-not-allowed disabled:opacity-50 sm:h-14 sm:text-2xl md:h-16 ${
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
                                <p role="alert" className="break-words rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600 [overflow-wrap:anywhere]">{submitError}</p>
                            )}

                            <button
                                type="button"
                                onClick={handleSubmit}
                                disabled={!canSubmit || submitting}
                                className="min-h-12 w-full cursor-pointer rounded-lg bg-blue-600 py-2 text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                {submitting ? "Memproses..." : "Submit"}
                            </button>
                        </section>
                    </div>
                </Dialog>
            )}

            {/* Modal Struk */}
            {receipt && (
                <Dialog
                    open={Boolean(receipt)}
                    onClose={closeReceipt}
                    closeOnBackdrop={false}
                    labelledBy="pos-receipt-dialog-title"
                    className="w-full max-w-md space-y-3 rounded-xl"
                >
                        <h2 id="pos-receipt-dialog-title" className="sr-only">Struk transaksi</h2>
                        <div id="printable-receipt" className="max-h-[min(70dvh,42rem)] overflow-y-auto rounded-xl bg-white px-4 py-5 text-base sm:px-8 sm:py-8 sm:text-lg">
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
                                type="button"
                                onClick={closeReceipt}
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
            )}
        </div>
    )
}

export default Cashier;
