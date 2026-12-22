import { useEffect, useRef, type FormEvent, type KeyboardEvent } from "react";
import { Icon } from "@iconify/react";
import { IrisButton } from "./IrisChatUi";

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
    placeholder = "Tanya omzet, produk terlaris, atau temuan penjualan...",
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
                className={`flex items-end gap-2 rounded-2xl border bg-iris-surface px-4 py-2 shadow-xs transition-colors focus-within:ring-2 ${
                    isOverLimit
                        ? "border-iris-danger-border focus-within:border-iris-danger focus-within:ring-iris-danger-subtle"
                        : "border-iris-border focus-within:border-iris-primary focus-within:ring-iris-primary-subtle"
                }`}
            >
                <textarea
                    ref={textareaRef}
                    rows={1}
                    aria-label="Pesan untuk asisten analitik"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder={
                        quotaBlocked
                            ? "Batas tercapai. Draf kamu tetap tersimpan hingga batas diatur ulang."
                            : placeholder
                    }
                    className="max-h-40 min-h-11 min-w-0 flex-1 resize-none bg-transparent py-2 text-[15px] leading-relaxed text-iris-foreground outline-none placeholder:text-iris-muted"
                />

                {isStreaming ? (
                    <IrisButton
                        type="button"
                        variant="secondary"
                        size="icon"
                        onClick={onStop}
                        aria-label="Hentikan jawaban"
                        title="Hentikan jawaban"
                        className="shrink-0 bg-iris-foreground-strong text-iris-primary-foreground hover:bg-iris-foreground"
                    >
                        <Icon icon="lucide:square" width={20} height={20} />
                    </IrisButton>
                ) : (
                    <IrisButton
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
                        className="shrink-0"
                    >
                        <Icon icon="lucide:arrow-up" width={20} height={20} />
                    </IrisButton>
                )}
            </div>
            <div className="mt-2 flex items-center justify-between gap-2 px-1 text-xs text-iris-muted">
                <span className="hidden sm:inline">
                    Tekan Enter untuk mengirim · Shift+Enter untuk baris baru
                </span>
                {(charCount >= Math.floor(maxChars * 0.75) || isOverLimit) && (
                    <span
                        className={`ml-auto tabular-nums ${
                            isOverLimit
                                ? "font-semibold text-iris-danger"
                                : "text-iris-muted"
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
