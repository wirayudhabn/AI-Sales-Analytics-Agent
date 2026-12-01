import { Icon } from "@iconify/react";

export function LoadingState({ label = "Memuat data..." }: { label?: string }) {
    return (
        <div className="flex items-center justify-center gap-3 py-16 text-gray-500">
            <Icon icon="svg-spinners:ring-resolver" className="text-2xl text-blue-600" />
            <p>{label}</p>
        </div>
    );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
    return (
        <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
            <Icon icon="lucide:triangle-alert" className="text-3xl text-red-500" />
            <p className="max-w-lg text-red-600">{message}</p>
            {onRetry && (
                <button
                    type="button"
                    onClick={onRetry}
                    className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700"
                >
                    Coba lagi
                </button>
            )}
        </div>
    );
}

export function EmptyState({ message = "Belum ada data" }: { message?: string }) {
    return (
        <div className="flex flex-col items-center justify-center gap-3 py-16 text-center text-gray-500">
            <Icon icon="lucide:inbox" className="text-3xl" />
            <p>{message}</p>
        </div>
    );
}
