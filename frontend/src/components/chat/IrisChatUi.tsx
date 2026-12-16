import { forwardRef, type HTMLAttributes } from "react";
import { Icon } from "@iconify/react";
import { cn } from "../../lib/utils";
import { Badge, type BadgeProps } from "../ui/badge";
import { Button, type ButtonProps } from "../ui/button";
import { Card } from "../ui/card";

type IrisCardProps = HTMLAttributes<HTMLDivElement>;

export function IrisCard({ className, ...props }: IrisCardProps) {
    return (
        <Card
            className={cn(
                "rounded-xl border-iris-border bg-iris-surface text-iris-foreground shadow-xs",
                className,
            )}
            {...props}
        />
    );
}

type IrisBadgeProps = Omit<BadgeProps, "variant"> & {
    tone?: "primary" | "success" | "danger" | "neutral";
};

const irisBadgeTones: Record<NonNullable<IrisBadgeProps["tone"]>, string> = {
    primary: "border-iris-primary-border bg-iris-primary-subtle text-iris-primary",
    success: "border-iris-success-border bg-iris-success-subtle text-iris-success",
    danger: "border-iris-danger-border bg-iris-danger-subtle text-iris-danger",
    neutral: "border-iris-border bg-iris-surface-muted text-iris-muted",
};

export function IrisBadge({ className, tone = "primary", ...props }: IrisBadgeProps) {
    return (
        <Badge
            variant="outline"
            className={cn(
                "rounded-lg border px-3 py-1 text-sm font-medium",
                irisBadgeTones[tone],
                className,
            )}
            {...props}
        />
    );
}

const irisButtonVariants: Record<NonNullable<ButtonProps["variant"]>, string> = {
    default:
        "bg-iris-primary text-iris-primary-foreground hover:bg-iris-primary-hover active:bg-iris-primary-hover",
    secondary:
        "bg-iris-surface-hover text-iris-foreground hover:bg-iris-border active:bg-iris-border",
    outline:
        "border-iris-border bg-iris-surface text-iris-foreground hover:bg-iris-surface-muted hover:text-iris-foreground-strong active:bg-iris-surface-hover",
    ghost:
        "text-iris-muted hover:bg-iris-surface-hover hover:text-iris-foreground-strong active:bg-iris-surface-hover",
    destructive:
        "bg-iris-danger text-iris-primary-foreground hover:bg-iris-danger-hover active:bg-iris-danger-hover",
};

export const IrisButton = forwardRef<HTMLButtonElement, ButtonProps>(
    ({ className, variant = "default", size, ...props }, ref) => (
        <Button
            ref={ref}
            variant={variant}
            size={size}
            className={cn(
                irisButtonVariants[variant ?? "default"],
                size === "icon" ? "size-11 lg:size-10" : "min-h-11 lg:min-h-10",
                "rounded-lg text-sm focus-visible:outline-iris-primary",
                className,
            )}
            {...props}
        />
    ),
);
IrisButton.displayName = "IrisButton";

export function IrisLoadingState({ label }: { label: string }) {
    return (
        <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-center gap-3 px-4 py-12 text-center text-sm text-iris-muted sm:py-16"
        >
            <Icon
                icon="lucide:loader-circle"
                width={20}
                height={20}
                className="animate-spin text-iris-primary"
                aria-hidden="true"
            />
            <p>{label}</p>
        </div>
    );
}

export function IrisErrorState({
    message,
    onRetry,
}: {
    message: string;
    onRetry?: () => void;
}) {
    return (
        <div
            role="alert"
            className="flex flex-col items-center justify-center gap-4 px-4 py-12 text-center sm:py-16"
        >
            <Icon
                icon="lucide:triangle-alert"
                width={20}
                height={20}
                className="text-iris-danger"
                aria-hidden="true"
            />
            <p className="max-w-lg break-words text-sm text-iris-danger-foreground [overflow-wrap:anywhere]">
                {message}
            </p>
            {onRetry && (
                <IrisButton type="button" onClick={onRetry}>
                    Coba lagi
                </IrisButton>
            )}
        </div>
    );
}

export function IrisEmptyState({
    message,
    compact = false,
}: {
    message: string;
    compact?: boolean;
}) {
    return (
        <div
            role="status"
            aria-live="polite"
            className={`flex ${
                compact
                    ? "items-start gap-2 p-4 text-left"
                    : "flex-col items-center justify-center gap-4 px-4 py-12 text-center sm:py-16"
            } text-sm text-iris-muted`}
        >
            <Icon
                icon="lucide:inbox"
                width={compact ? 16 : 20}
                height={compact ? 16 : 20}
                aria-hidden="true"
            />
            <p className="break-words [overflow-wrap:anywhere]">{message}</p>
        </div>
    );
}
