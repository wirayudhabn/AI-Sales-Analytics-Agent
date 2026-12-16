import { useEffect, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import Dialog from "../layout/Dialog";
import { Button } from "../ui/button";
import type { AiQuotaStatus } from "../../services/chat";
import { formatUsagePercentage, getQuotaNotice } from "../../utils/quotaUi.js";

type QuotaUsageBarProps = {
    quota: AiQuotaStatus | null;
};

function getUsageColor(percentage: number): string {
    if (percentage >= 100) return "text-red-600";
    if (percentage >= 80) return "text-amber-600";
    return "text-blue-600";
}

function getBarColor(percentage: number): string {
    if (percentage >= 100) return "bg-red-600";
    if (percentage >= 80) return "bg-amber-500";
    return "bg-blue-600";
}

function clockLabel(label: string): string {
    return label.replace(":", ".");
}

function QuotaPanelContent({
    quota,
    onClose,
}: {
    quota: AiQuotaStatus;
    onClose: () => void;
}) {
    const percentage = Math.min(100, Math.max(0, quota.daily.percentage));

    return (
        <section className="space-y-4 rounded-xl border border-gray-200 bg-white p-4 shadow-xl">
            <div className="flex items-center justify-between gap-3">
                <h2 id="iris-quota-title" className="text-base font-bold text-gray-900">
                    Batas penggunaan
                </h2>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={onClose}
                    aria-label="Tutup batas penggunaan"
                    className="size-11 shrink-0"
                >
                    <Icon icon="lucide:x" width={18} height={18} aria-hidden="true" />
                </Button>
            </div>

            <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="font-semibold text-gray-800">Hari ini</span>
                    <span className={`shrink-0 font-semibold tabular-nums ${getUsageColor(percentage)}`}>
                        {formatUsagePercentage(percentage)} terpakai
                    </span>
                </div>
                <div
                    role="progressbar"
                    aria-label="Pemakaian hari ini"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percentage}
                    className="h-1.5 w-full overflow-hidden rounded-full bg-gray-200"
                >
                    <div
                        className={`h-full rounded-full transition-[width] duration-300 ${getBarColor(percentage)}`}
                        style={{ width: `${percentage}%` }}
                    />
                </div>
                <p className="text-xs text-gray-500">
                    Diperbarui pukul {clockLabel(quota.daily.reset_label)}
                </p>
            </div>
        </section>
    );
}

const QuotaUsageBar = ({ quota }: QuotaUsageBarProps) => {
    const [open, setOpen] = useState(false);
    const [isMobile, setIsMobile] = useState(() =>
        window.matchMedia("(max-width: 767px)").matches,
    );
    const triggerRef = useRef<HTMLButtonElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const media = window.matchMedia("(max-width: 767px)");
        const updateViewport = (event: MediaQueryListEvent) => {
            setIsMobile(event.matches);
            setOpen(false);
        };
        media.addEventListener("change", updateViewport);
        return () => media.removeEventListener("change", updateViewport);
    }, []);

    useEffect(() => {
        if (!open || isMobile) return;

        const closeOnOutsideClick = (event: PointerEvent) => {
            const target = event.target;
            if (
                target instanceof Node &&
                !panelRef.current?.contains(target) &&
                !triggerRef.current?.contains(target)
            ) {
                setOpen(false);
            }
        };
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.preventDefault();
                setOpen(false);
                triggerRef.current?.focus();
            }
        };
        document.addEventListener("pointerdown", closeOnOutsideClick);
        document.addEventListener("keydown", closeOnEscape);
        return () => {
            document.removeEventListener("pointerdown", closeOnOutsideClick);
            document.removeEventListener("keydown", closeOnEscape);
        };
    }, [open, isMobile]);

    if (!quota) return null;

    const percentage = Math.min(100, Math.max(0, quota.daily.percentage));
    const ringColor =
        percentage >= 100 ? "#dc2626" : percentage >= 80 ? "#d97706" : "#2563eb";
    const closePanel = () => {
        setOpen(false);
        if (!isMobile) triggerRef.current?.focus();
    };

    return (
        <div className="relative flex shrink-0 items-center">
            <Button
                ref={triggerRef}
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Batas penggunaan hari ini: ${formatUsagePercentage(percentage)} terpakai`}
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-controls={open ? "iris-quota-title" : undefined}
                title="Batas penggunaan"
                onClick={() => setOpen((current) => !current)}
                className="size-11 rounded-full p-0"
            >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 -rotate-90">
                    <circle
                        cx="12"
                        cy="12"
                        r="9"
                        fill="none"
                        stroke="#e5e7eb"
                        strokeWidth="3"
                    />
                    <circle
                        cx="12"
                        cy="12"
                        r="9"
                        fill="none"
                        stroke={ringColor}
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeDasharray={`${(percentage / 100) * 56.55} 56.55`}
                    />
                </svg>
            </Button>

            {isMobile ? (
                <Dialog
                    open={open}
                    onClose={closePanel}
                    labelledBy="iris-quota-title"
                    placement="bottom"
                    className="w-full max-w-md"
                >
                    <QuotaPanelContent quota={quota} onClose={closePanel} />
                </Dialog>
            ) : (
                open && (
                    <div
                        ref={panelRef}
                        role="dialog"
                        aria-labelledby="iris-quota-title"
                        className="absolute right-0 top-full z-50 mt-1 w-[min(21rem,calc(100vw-1rem))]"
                    >
                        <QuotaPanelContent quota={quota} onClose={closePanel} />
                    </div>
                )
            )}
        </div>
    );
};

export function QuotaAlert({ quota }: QuotaUsageBarProps) {
    const [dismissedKey, setDismissedKey] = useState<string | null>(null);
    const notice = getQuotaNotice(quota);
    if (!notice || notice.key === dismissedKey) return null;

    return (
        <div
            role={notice.blocked ? "alert" : "status"}
            className={`mb-2 flex min-w-0 items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                notice.blocked
                    ? "border-red-200 bg-red-50 text-red-800"
                    : "border-amber-200 bg-amber-50 text-amber-900"
            }`}
        >
            <Icon
                icon={notice.blocked ? "lucide:ban" : "lucide:triangle-alert"}
                width={15}
                height={15}
                className="shrink-0"
                aria-hidden="true"
            />
            <span className="min-w-0 flex-1 break-words">{notice.message}</span>
            {notice.dismissible && (
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setDismissedKey(notice.key)}
                    aria-label="Tutup peringatan penggunaan"
                    className="size-8 shrink-0 rounded-md"
                >
                    <Icon icon="lucide:x" width={14} height={14} aria-hidden="true" />
                </Button>
            )}
        </div>
    );
}

export default QuotaUsageBar;
