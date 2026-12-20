import { useEffect, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import Dialog from "../layout/Dialog";
import { IrisButton } from "./IrisChatUi";
import type { AiQuotaStatus } from "../../services/chat";
import { formatUsagePercentage, getQuotaNotice } from "../../utils/quotaUi.js";

type QuotaUsageBarProps = {
    quota: AiQuotaStatus | null;
    loadError?: boolean;
    onRetry?: () => Promise<AiQuotaStatus | null>;
};

function getUsageColor(percentage: number): string {
    if (percentage >= 100) return "text-iris-danger";
    if (percentage >= 80) return "text-iris-warning";
    return "text-iris-primary";
}

function getBarColor(percentage: number): string {
    if (percentage >= 100) return "bg-iris-danger";
    if (percentage >= 80) return "bg-iris-warning";
    return "bg-iris-primary";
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
        <section
            id="iris-quota-panel"
            className="space-y-4 rounded-xl border border-iris-border bg-iris-surface p-4 shadow-xl"
        >
            <div className="flex items-center justify-between gap-3">
                <h2 id="iris-quota-title" className="text-base font-bold text-iris-foreground-strong">
                    Batas penggunaan
                </h2>
                <IrisButton
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={onClose}
                    aria-label="Tutup batas penggunaan"
                    className="shrink-0"
                >
                    <Icon icon="lucide:x" width={20} height={20} aria-hidden="true" />
                </IrisButton>
            </div>

            <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="font-semibold text-iris-foreground">Hari ini</span>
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
                    className="h-1.5 w-full overflow-hidden rounded-full bg-iris-surface-hover"
                >
                    <div
                        className={`h-full rounded-full transition-[width] duration-300 ${getBarColor(percentage)}`}
                        style={{ width: `${percentage}%` }}
                    />
                </div>
                <p className="text-xs text-iris-muted">
                    Diperbarui pukul {clockLabel(quota.daily.reset_label)}
                </p>
            </div>
        </section>
    );
}

const QuotaUsageBar = ({ quota, loadError = false, onRetry }: QuotaUsageBarProps) => {
    const [open, setOpen] = useState(false);
    const [isMobile, setIsMobile] = useState(() =>
        window.matchMedia("(max-width: 767px)").matches,
    );
    const [isRetrying, setIsRetrying] = useState(false);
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

        const frame = window.requestAnimationFrame(() => {
            panelRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
        });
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
            window.cancelAnimationFrame(frame);
            document.removeEventListener("pointerdown", closeOnOutsideClick);
            document.removeEventListener("keydown", closeOnEscape);
        };
    }, [open, isMobile]);

    if (!quota) {
        const retryLoad = async () => {
            if (!loadError || !onRetry || isRetrying) return;
            setIsRetrying(true);
            try {
                await onRetry();
            } finally {
                setIsRetrying(false);
            }
        };
        const label = loadError
            ? "Batas penggunaan gagal dimuat. Ketuk untuk mencoba lagi."
            : "Memuat batas penggunaan";
        return (
            <IrisButton
                type="button"
                variant="ghost"
                size="icon"
                disabled={!loadError || !onRetry || isRetrying}
                onClick={() => void retryLoad()}
                aria-label={isRetrying ? "Memuat batas penggunaan" : label}
                title={isRetrying ? "Memuat batas penggunaan" : label}
            >
                <Icon
                    icon={loadError && !isRetrying ? "lucide:rotate-cw" : "lucide:loader-circle"}
                    width={20}
                    height={20}
                    className={isRetrying ? "animate-spin text-iris-primary" : "text-iris-muted"}
                    aria-hidden="true"
                />
            </IrisButton>
        );
    }

    const percentage = Math.min(100, Math.max(0, quota.daily.percentage));
    const ringColor =
        percentage >= 100
            ? "var(--color-iris-danger)"
            : percentage >= 80
              ? "var(--color-iris-warning)"
              : "var(--color-iris-primary)";
    const closePanel = () => {
        setOpen(false);
        if (!isMobile) triggerRef.current?.focus();
    };

    return (
        <div className="relative flex shrink-0 items-center">
            <IrisButton
                ref={triggerRef}
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Batas penggunaan hari ini: ${formatUsagePercentage(percentage)} terpakai${loadError ? ". Gagal diperbarui." : ""}`}
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-controls={open ? "iris-quota-panel" : undefined}
                title={loadError ? "Batas penggunaan (data terakhir; gagal diperbarui)" : "Batas penggunaan"}
                onClick={() => setOpen((current) => !current)}
                className="rounded-full p-0"
            >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 -rotate-90">
                    <circle
                        cx="12"
                        cy="12"
                        r="9"
                        fill="none"
                        stroke="var(--color-iris-border)"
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
            </IrisButton>

            {isMobile ? (
                <Dialog
                    open={open}
                    onClose={closePanel}
                    labelledBy="iris-quota-title"
                    placement="bottom"
                    backdropStyle={{ backgroundColor: "var(--color-iris-backdrop)" }}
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
                    ? "border-iris-danger-border bg-iris-danger-subtle text-iris-danger-foreground"
                    : "border-iris-warning-border bg-iris-warning-subtle text-iris-warning-foreground"
            }`}
        >
            <Icon
                icon={notice.blocked ? "lucide:ban" : "lucide:triangle-alert"}
                width={16}
                height={16}
                className="shrink-0"
                aria-hidden="true"
            />
            <span className="min-w-0 flex-1 break-words">{notice.message}</span>
            {notice.dismissible && (
                <IrisButton
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setDismissedKey(notice.key)}
                    aria-label="Tutup peringatan penggunaan"
                    className="shrink-0"
                >
                    <Icon icon="lucide:x" width={16} height={16} aria-hidden="true" />
                </IrisButton>
            )}
        </div>
    );
}

export default QuotaUsageBar;
