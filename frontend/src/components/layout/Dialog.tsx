import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";

type DialogProps = {
    open: boolean;
    onClose: () => void;
    labelledBy: string;
    children: ReactNode;
    className?: string;
    placement?: "center" | "bottom";
    closeOnBackdrop?: boolean;
    backdropStyle?: CSSProperties;
};

const FOCUSABLE = [
    "a[href]",
    "button:not([disabled])",
    "input:not([disabled])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    "[tabindex]:not([tabindex='-1'])",
].join(",");

const Dialog = ({
    open,
    onClose,
    labelledBy,
    children,
    className = "",
    placement = "center",
    closeOnBackdrop = true,
    backdropStyle,
}: DialogProps) => {
    const panelRef = useRef<HTMLDivElement>(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    useEffect(() => {
        if (!open) return;

        const panel = panelRef.current;
        const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";

        const getFocusable = () =>
            Array.from(panel?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter(
                (element) =>
                    !element.hasAttribute("hidden") &&
                    element.getAttribute("aria-hidden") !== "true" &&
                    !element.closest("[inert]"),
            );

        const frame = window.requestAnimationFrame(() => {
            const first = panel?.querySelector<HTMLElement>("[data-dialog-initial-focus]") ?? getFocusable()[0];
            (first ?? panel)?.focus();
        });

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.preventDefault();
                onCloseRef.current();
                return;
            }
            if (event.key !== "Tab") return;

            const focusable = getFocusable();
            if (focusable.length === 0) {
                event.preventDefault();
                panel?.focus();
                return;
            }

            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && (document.activeElement === first || !panel?.contains(document.activeElement))) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && (document.activeElement === last || !panel?.contains(document.activeElement))) {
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
    }, [open]);

    if (!open) return null;

    return (
        <div
            className={`fixed inset-0 z-50 flex overflow-y-auto overscroll-contain bg-dialog-backdrop p-2 sm:p-4 pt-[calc(0.5rem+env(safe-area-inset-top))] pb-[calc(0.5rem+env(safe-area-inset-bottom))] sm:pt-[calc(1rem+env(safe-area-inset-top))] sm:pb-[calc(1rem+env(safe-area-inset-bottom))] ${
                placement === "bottom" ? "items-end justify-center" : "items-center justify-center"
            }`}
            style={backdropStyle}
            onClick={(event) => {
                if (closeOnBackdrop && event.target === event.currentTarget) onCloseRef.current();
            }}
        >
            <div
                ref={panelRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={labelledBy}
                tabIndex={-1}
                className={`${placement === "bottom" ? "mt-auto mb-0" : "my-auto"} max-h-[calc(100dvh-1rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] min-w-0 overflow-y-auto overscroll-contain rounded-2xl bg-white p-5 shadow-xl outline-none sm:p-6 ${className}`}
            >
                {children}
            </div>
        </div>
    );
};

export default Dialog;
