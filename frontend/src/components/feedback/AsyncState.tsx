import { Icon } from "@iconify/react";

export function LoadingState({ label = "Memuat data..." }: { label?: string }) {
    return (
        <div role="status" aria-live="polite" className="flex items-center justify-center gap-3 px-4 py-12 text-center text-gray-500 sm:py-16">
            <Icon icon="svg-spinners:ring-resolver" className="text-2xl text-blue-600" />
            <p>{label}</p>
        </div>
    );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
    return (
        <div role="alert" className="flex flex-col items-center justify-center gap-3 px-4 py-12 text-center sm:py-16">
            <Icon icon="lucide:triangle-alert" className="text-3xl text-red-500" />
            <p className="max-w-lg break-words text-red-600 [overflow-wrap:anywhere]">{message}</p>
            {onRetry && (
                <button
                    type="button"
                    onClick={onRetry}
                    className="flex min-h-11 cursor-pointer items-center justify-center rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700"
                >
                    Coba lagi
                </button>
            )}
        </div>
    );
}

export function EmptyState({ message = "Belum ada data" }: { message?: string }) {
    return (
        <div role="status" aria-live="polite" className="flex flex-col items-center justify-center gap-3 px-4 py-12 text-center text-gray-500 sm:py-16">
            <Icon icon="lucide:inbox" className="text-3xl" />
            <p className="break-words [overflow-wrap:anywhere]">{message}</p>
        </div>
    );
}
