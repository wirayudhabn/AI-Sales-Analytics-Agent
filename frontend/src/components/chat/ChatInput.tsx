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
    placeholder?: string;
};

const ChatInput = ({
    value,
    onChange,
    onSubmit,
    onStop,
    isStreaming = false,
    disabled = false,
    placeholder = "Tanya omzet, produk terlaris, atau insight penjualan...",
}: ChatInputProps) => {
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    // Auto-resize tinggi textarea sesuai konten (maks 160px)
    useEffect(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = "auto";
        el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    }, [value]);

    const handleSubmit = (e: FormEvent) => {
        e.preventDefault();
        if (isStreaming || disabled || value.trim() === "") return;
        onSubmit();
    };

    const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (!isStreaming && !disabled && value.trim() !== "") {
                onSubmit();
            }
        }
    };

    return (
        <form
            onSubmit={handleSubmit}
            className="w-full max-w-3xl"
        >
            <div className="flex items-end gap-2 rounded-2xl border border-gray-200 bg-white px-3.5 py-2 shadow-xs transition-colors focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100">
                <textarea
                    ref={textareaRef}
                    rows={1}
                    aria-label="Pesan untuk Iris"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder={placeholder}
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
                        title="Kirim pesan"
                        disabled={disabled || value.trim() === ""}
                        className="size-10 shrink-0 rounded-xl"
                    >
                        <Icon icon="lucide:arrow-up" width={18} height={18} />
                    </Button>
                )}
            </div>
            <p className="mt-1.5 hidden text-center text-[11px] text-gray-400 sm:block">
                Enter untuk kirim • Shift+Enter untuk baris baru
            </p>
        </form>
    );
};

export default ChatInput;
