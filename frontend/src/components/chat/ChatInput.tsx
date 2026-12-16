import { useEffect, useRef, type FormEvent, type KeyboardEvent } from "react";
import { Icon } from "@iconify/react";
import { Button } from "../ui/button";

type ChatInputProps = {
    value: string;
    onChange: (value: string) => void;
    onSubmit: () => void;
    onStop?: () => void;
    isStreaming?: boolean;
    disabled?: boolean;
    quotaBlocked?: boolean;
    maxChars?: number;
    placeholder?: string;
};

const ChatInput = ({
    value,
    onChange,
    onSubmit,
    onStop,
    isStreaming = false,
    disabled = false,
    quotaBlocked = false,
    maxChars = 2000,
    placeholder = "Tanya omzet, produk terlaris, atau insight penjualan...",
}: ChatInputProps) => {
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const charCount = value.length;
    const isOverLimit = charCount > maxChars;
    const canSend = !isStreaming && !disabled && !quotaBlocked && !isOverLimit && value.trim() !== "";

    // Auto-resize tinggi textarea sesuai konten (maks 160px)
    useEffect(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = "auto";
        el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    }, [value]);

    const handleSubmit = (e: FormEvent) => {
        e.preventDefault();
        if (!canSend) return;
        onSubmit();
    };

    const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (canSend) {
                onSubmit();
            }
        }
    };

    return (
        <form onSubmit={handleSubmit} className="w-full max-w-3xl">
            <div
                className={`flex items-end gap-2 rounded-2xl border bg-white px-3.5 py-2 shadow-xs transition-colors focus-within:ring-2 ${
                    isOverLimit
                        ? "border-red-300 focus-within:border-red-400 focus-within:ring-red-100"
                        : "border-gray-200 focus-within:border-blue-400 focus-within:ring-blue-100"
                }`}
            >
                <textarea
                    ref={textareaRef}
                    rows={1}
                    aria-label="Pesan untuk Iris"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder={
                        quotaBlocked
                            ? "Kuota tercapai. Draf Anda tetap tersimpan hingga kuota reset."
                            : placeholder
                    }
                    className="max-h-40 min-h-[40px] min-w-0 flex-1 resize-none bg-transparent py-2 text-sm leading-relaxed text-gray-900 outline-none placeholder:text-gray-400 sm:text-[15px]"
                />

                {isStreaming ? (
                    <Button
                        type="button"
                        variant="secondary"
                        size="icon"
                        onClick={onStop}
                        aria-label="Hentikan jawaban"
                        title="Hentikan jawaban"
                        className="size-10 shrink-0 rounded-xl bg-gray-900 text-white hover:bg-gray-800"
                    >
                        <Icon icon="lucide:square" width={16} height={16} />
                    </Button>
                ) : (
                    <Button
                        type="submit"
                        size="icon"
                        aria-label="Kirim pesan"
                        title={
                            quotaBlocked
                                ? "Kuota telah habis"
                                : isOverLimit
                                  ? `Maksimal ${maxChars} karakter`
                                  : "Kirim pesan"
                        }
                        disabled={!canSend}
                        className="size-10 shrink-0 rounded-xl"
                    >
                        <Icon icon="lucide:arrow-up" width={18} height={18} />
                    </Button>
                )}
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2 px-1 text-[11px] text-gray-400">
                <span className="hidden sm:inline">
                    Enter untuk kirim • Shift+Enter untuk baris baru
                </span>
                {(charCount >= Math.floor(maxChars * 0.75) || isOverLimit) && (
                    <span
                        className={`ml-auto tabular-nums ${
                            isOverLimit ? "font-semibold text-red-600" : "text-gray-500"
                        }`}
                    >
                        {charCount.toLocaleString("id-ID")} / {maxChars.toLocaleString("id-ID")} karakter
                    </span>
                )}
            </div>
        </form>
    );
};

export default ChatInput;
