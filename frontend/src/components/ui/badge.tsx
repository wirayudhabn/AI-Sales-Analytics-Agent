import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

const badgeVariants = cva(
    "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors",
    {
        variants: {
            variant: {
                default: "border-blue-200 bg-blue-50 text-blue-700",
                secondary: "border-gray-200 bg-gray-100 text-gray-700",
                positive: "border-emerald-200 bg-emerald-50 text-emerald-700",
                negative: "border-rose-200 bg-rose-50 text-rose-700",
                outline: "border-gray-200 bg-white text-gray-700",
            },
        },
        defaultVariants: {
            variant: "default",
        },
    },
);

export interface BadgeProps
    extends React.HTMLAttributes<HTMLSpanElement>,
        VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
    return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
