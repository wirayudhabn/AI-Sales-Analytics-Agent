import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Icon } from "@iconify/react";
import { useAuth } from "../../context/AuthContext";

type SidebarProps = {
    hide: boolean;
    mobileOpen: boolean;
    page: number;
    onMobileNavigate: () => void;
};

const Sidebar = ({ hide, mobileOpen, page, onMobileNavigate }: SidebarProps) => {
    const navigate = useNavigate();
    const { logout } = useAuth();
    const isIrisPage = page === 4;
    const [signingOut, setSigningOut] = useState(false);
    const navRef = useRef<HTMLElement>(null);
    const onMobileNavigateRef = useRef(onMobileNavigate);
    onMobileNavigateRef.current = onMobileNavigate;

    useEffect(() => {
        if (!mobileOpen) return;

        const nav = navRef.current;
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
            nav?.querySelector<HTMLElement>("[data-nav-initial-focus]")?.focus();
        });
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.preventDefault();
                onMobileNavigateRef.current();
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

    useEffect(() => {
        const media = window.matchMedia("(min-width: 768px)");
        const closeOnDesktop = (event: MediaQueryListEvent) => {
            if (event.matches) onMobileNavigate();
        };
        media.addEventListener("change", closeOnDesktop);
        return () => media.removeEventListener("change", closeOnDesktop);
    }, [onMobileNavigate]);

    const handleLogout = async () => {
        if (signingOut) return;
        setSigningOut(true);
        try {
            await logout();
            navigate("/login", { replace: true });
        } finally {
            setSigningOut(false);
            onMobileNavigate();
        }
    };

    const links = isIrisPage
        ? [
              { to: "/", label: "Ringkasan", icon: "lucide:layout-dashboard" },
              { to: "/products", label: "Produk", icon: "lucide:package" },
              { to: "/orders", label: "Pesanan", icon: "lucide:receipt" },
              { to: "/iris-ai", label: "Iris AI", icon: "lucide:bot" },
              { to: "/cashiers", label: "Kasir", icon: "lucide:users" },
          ]
        : [
              { to: "/", label: "Overview", icon: "boxicons:grid-column-left" },
              { to: "/products", label: "Products", icon: "akar-icons:shipping-box-01" },
              { to: "/orders", label: "Orders", icon: "icon-park-outline:transaction-order" },
              { to: "/iris-ai", label: "Iris AI", icon: "mage:robot-happy" },
              { to: "/cashiers", label: "Kasir", icon: "lucide:users" },
          ];

    return (
        <>
            {mobileOpen && (
                <button
                    type="button"
                    aria-label="Tutup menu navigasi"
                    onClick={onMobileNavigate}
                    className={`fixed inset-0 z-30 md:hidden ${isIrisPage ? "bg-iris-backdrop" : "bg-black/40"}`}
                />
            )}
            <nav
                id="owner-navigation"
                ref={navRef}
                aria-label="Navigasi utama"
                className={`fixed inset-y-0 left-0 z-40 flex h-dvh w-[min(18rem,85vw)] shrink-0 flex-col gap-3 border-r p-3 font-semibold shadow-xl transition-transform duration-200 md:sticky md:top-0 md:z-auto md:h-dvh md:translate-x-0 md:shadow-none ${
                    isIrisPage ? "border-iris-border bg-iris-surface" : "border-gray-300 bg-neutral-50"
                } ${
                    mobileOpen ? "translate-x-0" : "invisible -translate-x-full md:visible"
                } ${hide ? "md:w-16" : "md:w-56"}`}
            >
                <div className="flex items-center justify-between gap-2 p-2">
                    <Link
                        to="/"
                        onClick={onMobileNavigate}
                        className="flex min-w-0 items-center gap-2"
                        aria-label="Iris - Beranda"
                    >
                        <img src="/logo.png" alt="" className="size-7 shrink-0 object-contain" />
                        <span
                            className={`${isIrisPage ? "text-iris-primary" : "text-blue-600"} ${hide ? "md:hidden" : ""}`}
                        >
                            Iris
                        </span>
                    </Link>
                    <button
                        type="button"
                        onClick={onMobileNavigate}
                        aria-label="Tutup menu navigasi"
                        className={`flex size-11 shrink-0 items-center justify-center rounded-lg md:hidden ${
                            isIrisPage
                                ? "text-iris-muted hover:bg-iris-surface-hover focus-visible:outline-iris-primary"
                                : "text-gray-600 hover:bg-gray-100 focus-visible:outline-2"
                        }`}
                    >
                        <Icon icon="lucide:x" width={20} height={20} />
                    </button>
                </div>

                <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain p-1">
                    {links.map((link, index) => (
                        <Link
                            key={link.to}
                            to={link.to}
                            data-nav-initial-focus={index === 0 ? "" : undefined}
                            onClick={onMobileNavigate}
                            aria-label={hide ? link.label : undefined}
                            aria-current={page === index + 1 ? "page" : undefined}
                            title={hide ? link.label : undefined}
                            className={`flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 focus-visible:outline-2 ${
                                page === index + 1
                                    ? isIrisPage
                                        ? "bg-iris-primary-subtle text-iris-primary"
                                        : "bg-blue-100 text-blue-700"
                                    : isIrisPage
                                      ? "text-iris-foreground hover:bg-iris-surface-hover focus-visible:outline-iris-primary"
                                      : "text-gray-700 hover:bg-gray-100"
                            }`}
                        >
                            <Icon
                                className={isIrisPage ? "shrink-0" : "shrink-0 text-xl"}
                                width={20}
                                height={20}
                                icon={link.icon}
                                aria-hidden="true"
                            />
                            <span className={hide ? "md:hidden" : ""}>{link.label}</span>
                        </Link>
                    ))}
                </div>

                <button
                    type="button"
                    onClick={() => void handleLogout()}
                    disabled={signingOut}
                    aria-label={signingOut ? "Sedang keluar" : "Keluar"}
                    title={hide ? "Keluar" : undefined}
                    className={`flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 disabled:cursor-not-allowed disabled:opacity-50 ${
                        isIrisPage
                            ? "text-iris-danger hover:bg-iris-danger-subtle focus-visible:outline-iris-primary"
                            : "text-red-600 hover:bg-red-50"
                    } ${
                        hide ? "md:justify-center md:px-2" : ""
                    }`}
                >
                    <Icon
                        className={isIrisPage ? "shrink-0" : "shrink-0 text-xl"}
                        width={20}
                        height={20}
                        icon={isIrisPage ? "lucide:log-out" : "boxicons:arrow-out-left-square-half-filled"}
                        aria-hidden="true"
                    />
                    <span className={hide ? "md:hidden" : ""}>
                        {isIrisPage
                            ? signingOut
                                ? "Sedang keluar..."
                                : "Keluar"
                            : signingOut
                              ? "Keluar..."
                              : "Sign Out"}
                    </span>
                </button>
            </nav>
        </>
    );
};

export default Sidebar;
