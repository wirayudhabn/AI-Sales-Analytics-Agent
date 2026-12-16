import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Icon } from "@iconify/react";
import { useAuth } from "../../context/AuthContext";

const links = [
    { to: "/cashier", label: "Kasir", icon: "boxicons:grid-column-left" },
    { to: "/history", label: "Riwayat", icon: "icon-park-outline:transaction-order" },
];

const SidebarCashier = ({ page }: { page: number }) => {
    const navigate = useNavigate();
    const location = useLocation();
    const { logout } = useAuth();
    const [signingOut, setSigningOut] = useState(false);
    const [mobileOpen, setMobileOpen] = useState(false);
    const mobileNavRef = useRef<HTMLElement>(null);

    useEffect(() => {
        setMobileOpen(false);
    }, [location.pathname]);

    useEffect(() => {
        const media = window.matchMedia("(min-width: 768px)");
        const closeOnDesktop = (event: MediaQueryListEvent) => {
            if (event.matches) setMobileOpen(false);
        };
        media.addEventListener("change", closeOnDesktop);
        return () => {
            media.removeEventListener("change", closeOnDesktop);
        };
    }, []);

    useEffect(() => {
        if (!mobileOpen) return;

        const nav = mobileNavRef.current;
        const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        const getFocusable = () =>
            Array.from(
                nav?.querySelectorAll<HTMLElement>(
                    "a[href],button:not([disabled]),input:not([disabled]),[tabindex]:not([tabindex='-1'])",
                ) ?? [],
            );
        const frame = window.requestAnimationFrame(() => {
            nav?.querySelector<HTMLElement>("[data-cashier-nav-initial-focus]")?.focus();
        });
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.preventDefault();
                setMobileOpen(false);
                return;
            }
            if (event.key !== "Tab") return;
            const focusable = getFocusable();
            if (focusable.length === 0) {
                event.preventDefault();
                return;
            }
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && (document.activeElement === first || !nav?.contains(document.activeElement))) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && (document.activeElement === last || !nav?.contains(document.activeElement))) {
                event.preventDefault();
                first.focus();
            }
        };
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            window.cancelAnimationFrame(frame);
            document.removeEventListener("keydown", handleKeyDown);
            document.body.style.overflow = previousOverflow;
            if (previousFocus?.isConnected) previousFocus.focus();
        };
    }, [mobileOpen]);

    const handleLogout = async () => {
        if (signingOut) return;
        setSigningOut(true);
        try {
            await logout();
            navigate("/login", { replace: true });
        } finally {
            setSigningOut(false);
            setMobileOpen(false);
        }
    };

    return (
        <>
            <header className="fixed inset-x-0 top-0 z-20 flex h-[calc(3.5rem+env(safe-area-inset-top))] items-center justify-between border-b border-gray-300 bg-neutral-50 px-4 pt-[env(safe-area-inset-top)] md:hidden">
                <Link to="/cashier" className="flex items-center gap-2 font-semibold text-blue-600">
                    <img src="/logo.png" alt="" className="size-7 object-contain" />
                    IndoCafe POS
                </Link>
                <button
                    type="button"
                    id="cashier-menu-toggle"
                    aria-controls="cashier-mobile-navigation"
                    aria-expanded={mobileOpen}
                    aria-label={mobileOpen ? "Tutup menu navigasi" : "Buka menu navigasi"}
                    onClick={() => setMobileOpen((open) => !open)}
                    className="flex size-11 items-center justify-center rounded-lg hover:bg-gray-100"
                >
                    <Icon icon={mobileOpen ? "lucide:x" : "lucide:menu"} className="text-xl" aria-hidden="true" />
                </button>
            </header>

            {mobileOpen && (
                <button
                    type="button"
                    aria-label="Tutup menu navigasi"
                    onClick={() => setMobileOpen(false)}
                    className="fixed inset-0 z-30 bg-black/40 md:hidden"
                />
            )}

            <nav
                id="cashier-mobile-navigation"
                ref={mobileNavRef}
                aria-labelledby="cashier-navigation-title"
                aria-hidden={!mobileOpen}
                className={`fixed inset-y-0 left-0 z-40 flex h-dvh w-[min(18rem,85vw)] flex-col gap-3 border-r border-gray-300 bg-neutral-50 p-3 pt-[calc(1rem+env(safe-area-inset-top))] shadow-xl transition-transform duration-200 md:hidden ${
                    mobileOpen ? "translate-x-0" : "invisible -translate-x-full"
                }`}
            >
                <div className="flex items-center justify-between border-b border-gray-200 pb-2">
                    <span id="cashier-navigation-title" className="font-semibold text-blue-700">Menu</span>
                    <button
                        type="button"
                        aria-controls="cashier-mobile-navigation"
                        aria-expanded={mobileOpen}
                        aria-label="Tutup menu navigasi"
                        className="flex size-11 items-center justify-center rounded-lg hover:bg-gray-100"
                        onClick={() => setMobileOpen(false)}
                    >
                        <Icon icon="lucide:x" className="text-xl" aria-hidden="true" />
                    </button>
                </div>
                <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain">
                    {links.map((link, index) => (
                        <Link
                            key={link.to}
                            to={link.to}
                            data-cashier-nav-initial-focus={index === 0 ? "" : undefined}
                            onClick={() => setMobileOpen(false)}
                            aria-current={page === index + 1 ? "page" : undefined}
                            className={`flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 ${
                                page === index + 1 ? "bg-blue-100 text-blue-700" : "text-gray-700 hover:bg-gray-100"
                            }`}
                        >
                            <Icon icon={link.icon} className="text-xl" aria-hidden="true" />
                            {link.label}
                        </Link>
                    ))}
                </div>
                <button
                    type="button"
                    onClick={() => void handleLogout()}
                    disabled={signingOut}
                    className="flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                    <Icon icon="boxicons:arrow-out-left-square-half-filled" className="text-xl" aria-hidden="true" />
                    {signingOut ? "Sedang keluar..." : "Keluar"}
                </button>
            </nav>

            <nav
                aria-label="Navigasi kasir"
                className="sticky top-0 hidden h-dvh w-16 shrink-0 flex-col items-center gap-3 border-r border-gray-300 bg-neutral-50 p-2 font-semibold md:flex"
            >
                <Link to="/cashier" aria-label="IndoCafe POS" className="flex size-11 items-center justify-center p-2">
                    <img src="/logo.png" alt="" className="size-7 object-contain" />
                </Link>
                <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
                    {links.map((link, index) => (
                        <Link
                            key={link.to}
                            to={link.to}
                            aria-label={link.label}
                            title={link.label}
                            aria-current={page === index + 1 ? "page" : undefined}
                            className={`flex size-11 shrink-0 items-center justify-center rounded-lg ${
                                page === index + 1 ? "bg-blue-100 text-blue-700" : "text-gray-700 hover:bg-gray-100"
                            }`}
                        >
                            <Icon icon={link.icon} className="text-xl" aria-hidden="true" />
                        </Link>
                    ))}
                </div>
                <button
                    type="button"
                    onClick={() => void handleLogout()}
                    disabled={signingOut}
                    aria-label={signingOut ? "Sedang keluar" : "Keluar"}
                    title="Keluar"
                    className="flex size-11 shrink-0 items-center justify-center rounded-lg text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                    <Icon icon="boxicons:arrow-out-left-square-half-filled" className="text-xl" aria-hidden="true" />
                </button>
            </nav>
        </>
    );
};

export default SidebarCashier;
