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
        className={`sticky top-0 z-20 flex min-w-0 shrink-0 items-center gap-3 border-b border-gray-300 bg-neutral-50 font-semibold ${
            compact
                ? "relative h-14 px-3 py-0 sm:px-5 md:px-7"
                : "h-fit px-4 py-2 sm:px-5 md:px-7 md:py-2.5"
        }`}
    >
        <button
            type="button"
            onClick={handleClick}
            aria-controls="owner-navigation"
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? "Tutup menu navigasi" : "Buka menu navigasi"}
            className="flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-gray-100 focus-visible:outline-2 md:hidden"
        >
            <Icon className="text-xl" icon={mobileOpen ? "lucide:x" : "f7:sidebar-left"} aria-hidden="true" />
        </button>
        <button
            type="button"
            onClick={handleClick}
            aria-controls="owner-navigation"
            aria-expanded={!hide}
            aria-label={hide ? "Perluas navigasi" : "Ciutkan navigasi"}
            className="hidden size-11 shrink-0 items-center justify-center rounded-lg hover:bg-gray-100 focus-visible:outline-2 md:flex"
        >
            <Icon className="text-xl" icon={hide ? "f7:sidebar-left" : "iconoir:sidebar-collapse"} aria-hidden="true" />
        </button>
        {actions}
    </header>
);

export default Header;
