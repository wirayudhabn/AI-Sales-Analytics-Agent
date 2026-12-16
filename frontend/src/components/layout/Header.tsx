import { Icon } from "@iconify/react";
import type { ReactNode } from "react";

type HeaderProps = {
    hide: boolean;
    mobileOpen: boolean;
    handleClick: () => void;
    actions?: ReactNode;
    compact?: boolean;
};

const Header = ({ hide, mobileOpen, handleClick, actions, compact = false }: HeaderProps) => (
    <header
        className={`sticky top-0 z-20 flex min-w-0 shrink-0 items-center gap-3 font-semibold ${
            compact
                ? "relative h-14 border-b border-iris-border bg-iris-surface px-3 py-0 text-iris-foreground sm:px-5 md:px-7"
                : "h-fit border-b border-gray-300 bg-neutral-50 px-4 py-2 sm:px-5 md:px-7 md:py-2.5"
        }`}
    >
        <button
            type="button"
            onClick={handleClick}
            aria-controls="owner-navigation"
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? "Tutup menu navigasi" : "Buka menu navigasi"}
            title={mobileOpen ? "Tutup menu navigasi" : "Buka menu navigasi"}
            className={`flex size-11 shrink-0 items-center justify-center rounded-lg md:hidden ${
                compact
                    ? "text-iris-muted hover:bg-iris-surface-hover focus-visible:outline-iris-primary"
                    : "hover:bg-gray-100 focus-visible:outline-2"
            }`}
        >
            <Icon
                width={20}
                height={20}
                className={compact ? undefined : "text-xl"}
                icon={compact ? (mobileOpen ? "lucide:x" : "lucide:menu") : mobileOpen ? "lucide:x" : "f7:sidebar-left"}
                aria-hidden="true"
            />
        </button>
        <button
            type="button"
            onClick={handleClick}
            aria-controls="owner-navigation"
            aria-expanded={!hide}
            aria-label={hide ? "Perluas navigasi" : "Ciutkan navigasi"}
            title={hide ? "Perluas navigasi" : "Ciutkan navigasi"}
            className={`hidden size-11 shrink-0 items-center justify-center rounded-lg md:flex ${
                compact
                    ? "text-iris-muted hover:bg-iris-surface-hover focus-visible:outline-iris-primary"
                    : "hover:bg-gray-100 focus-visible:outline-2"
            }`}
        >
            <Icon
                width={20}
                height={20}
                className={compact ? undefined : "text-xl"}
                icon={compact ? (hide ? "lucide:panel-left-open" : "lucide:panel-left-close") : hide ? "f7:sidebar-left" : "iconoir:sidebar-collapse"}
                aria-hidden="true"
            />
        </button>
        {actions}
    </header>
);

export default Header;
