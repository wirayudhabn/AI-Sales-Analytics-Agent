import { useState } from "react";
import { Icon } from "@iconify/react";
import type { ChatMessageData } from "../../services/chat";
import { Button } from "../ui/button";
import MarkdownRenderer from "./MarkdownRenderer";
import SalesReportCard, { exportSalesReportCsv } from "./SalesReportCard";

type ChatMessageProps = {
    message: ChatMessageData;
    statusText?: string;
    onCopy?: (content: string) => void;
    onRegenerate?: (messageId: string) => void;
    onRetry?: (messageId: string) => void;
    onFollowUp?: (prompt: string) => void;
    disableActions?: boolean;
};

const ChatMessage = ({
    message,
    statusText,
    onCopy,
    onRegenerate,
    onRetry,
    onFollowUp,
    disableActions = false,
}: ChatMessageProps) => {
    const [copied, setCopied] = useState(false);

    if (message.role === "user") {
        return (
            <div className="flex justify-end">
                <div className="max-w-[88%] rounded-2xl rounded-br-sm bg-blue-600 px-4 py-2.5 text-sm leading-relaxed text-white shadow-xs sm:max-w-[75%] sm:text-[15px]">
                    <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                        {message.content}
                    </p>
                </div>
            </div>
        );
    }

    const handleCopy = async () => {
        const textToCopy = message.content.trim();
        if (!textToCopy) return;
        try {
            await navigator.clipboard.writeText(textToCopy);
            setCopied(true);
            onCopy?.(textToCopy);
            window.setTimeout(() => setCopied(false), 1800);
        } catch {
            // abaikan jika clipboard diblokir browser
        }
    };

    const hasCsvData = Boolean(message.report && message.report.table_rows.length > 0);
    const showToolbar =
        !message.isStreaming && !message.error && (message.content.trim() !== "" || Boolean(message.report));

    return (
        <article
            aria-label="Jawaban Iris"
            className="flex w-full max-w-3xl items-start gap-3"
        >
            {/* Ikon Iris kecil */}
            <div
                className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-blue-200 bg-blue-50 text-blue-600"
                aria-hidden="true"
            >
                <img src="/logo.png" alt="" className="size-4 object-contain" />
            </div>

            {/* Konten AI tanpa bubble */}
            <div className="min-w-0 flex-1 space-y-3">
                {message.error ? (
                    <div
                        role="alert"
                        className="flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50/70 p-3.5 text-sm text-red-700"
                    >
                        <div className="flex items-start gap-2">
                            <Icon
                                icon="lucide:alert-circle"
                                width={18}
                                height={18}
                                className="mt-0.5 shrink-0 text-red-600"
                            />
                            <p className="break-words [overflow-wrap:anywhere]">{message.error}</p>
                        </div>
                        {onRetry && (
                            <div>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => onRetry(message.id)}
                                    disabled={disableActions}
                                    className="border-red-200 bg-white text-red-700 hover:bg-red-50"
                                >
                                    <Icon icon="lucide:rotate-cw" width={14} height={14} />
                                    <span>Coba lagi</span>
                                </Button>
                            </div>
                        )}
                    </div>
                ) : message.report ? (
                    <SalesReportCard
                        report={message.report}
                        narrative={message.content}
                        isStreaming={message.isStreaming}
                        onFollowUp={onFollowUp}
                        disableFollowUp={disableActions}
                    />
                ) : message.content.trim() !== "" ? (
                    <div className="text-sm text-gray-800 sm:text-[15px]">
                        <MarkdownRenderer content={message.content} />
                    </div>
                ) : null}

                {/* Indikator proses saat streaming */}
                {message.isStreaming && (
                    <div
                        role="status"
                        aria-live="polite"
                        className="inline-flex items-center gap-2 text-xs font-medium text-gray-500"
                    >
                        <Icon
                            icon="svg-spinners:3-dots-fade"
                            width={16}
                            height={16}
                            className="text-blue-600"
                        />
                        <span>{statusText || "Iris sedang mengetik..."}</span>
                    </div>
                )}

                {/* Toolbar aksi: Salin, Buat ulang, Unduh CSV */}
                {showToolbar && (
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                        {message.content.trim() !== "" && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => void handleCopy()}
                                aria-label="Salin jawaban"
                                className="h-8 px-2 text-xs text-gray-500 hover:text-gray-900"
                            >
                                <Icon
                                    icon={copied ? "lucide:check" : "lucide:copy"}
                                    width={14}
                                    height={14}
                                    className={copied ? "text-emerald-600" : undefined}
                                />
                                <span>{copied ? "Tersalin" : "Salin"}</span>
                            </Button>
                        )}

                        {onRegenerate && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={disableActions}
                                onClick={() => onRegenerate(message.id)}
                                aria-label="Buat ulang jawaban"
                                className="h-8 px-2 text-xs text-gray-500 hover:text-gray-900"
                            >
                                <Icon icon="lucide:refresh-cw" width={14} height={14} />
                                <span>Buat ulang</span>
                            </Button>
                        )}

                        {hasCsvData && message.report && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => exportSalesReportCsv(message.report!)}
                                aria-label="Unduh laporan CSV"
                                className="h-8 px-2 text-xs text-gray-500 hover:text-gray-900"
                            >
                                <Icon icon="lucide:download" width={14} height={14} />
                                <span>Unduh CSV</span>
                            </Button>
                        )}
                    </div>
                )}
            </div>
        </article>
    );
};

export default ChatMessage;
