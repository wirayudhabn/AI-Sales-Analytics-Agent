import { useState } from "react";
import { Icon } from "@iconify/react";
import type { ChatMessageData } from "../../services/chat";
import { IrisButton } from "./IrisChatUi";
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
                <div className="max-w-[88%] rounded-2xl bg-iris-primary px-4 py-3 text-[15px] leading-relaxed text-iris-primary-foreground shadow-xs sm:max-w-[75%]">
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
            aria-label="Jawaban asisten analitik"
            className="flex w-full max-w-3xl items-start gap-3"
        >
            {/* Ikon asisten analitik */}
            <div
                className="mt-1 flex size-8 shrink-0 items-center justify-center rounded-full border border-iris-primary-border bg-iris-primary-subtle text-iris-primary"
                aria-hidden="true"
            >
                <img src="/logo.png" alt="" className="size-4 object-contain" />
            </div>

            {/* Konten AI tanpa bubble */}
            <div className="min-w-0 flex-1 space-y-3">
                {message.error ? (
                    <div
                        role="alert"
                        className="flex flex-col gap-4 rounded-xl border border-iris-danger-border bg-iris-danger-subtle p-4 text-[15px] text-iris-danger-foreground"
                    >
                        <div className="flex items-start gap-2">
                            <Icon
                                icon="lucide:alert-circle"
                                width={20}
                                height={20}
                                className="mt-1 shrink-0 text-iris-danger"
                            />
                            <p className="break-words [overflow-wrap:anywhere]">{message.error}</p>
                        </div>
                        {onRetry && (
                            <div>
                                <IrisButton
                                    type="button"
                                    variant="outline"
                                    onClick={() => onRetry(message.id)}
                                    disabled={disableActions}
                                    className="border-iris-danger-border bg-iris-surface text-iris-danger-foreground hover:bg-iris-danger-subtle"
                                >
                                    <Icon icon="lucide:rotate-cw" width={16} height={16} />
                                    <span>Coba lagi</span>
                                </IrisButton>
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
                    <div className="text-[15px] leading-relaxed text-iris-foreground">
                        <MarkdownRenderer content={message.content} />
                    </div>
                ) : null}

                {/* Indikator proses saat streaming */}
                {message.isStreaming && (
                    <div
                        role="status"
                        aria-live="polite"
                        className="inline-flex items-center gap-2 text-sm font-medium text-iris-muted"
                    >
                        <Icon
                            icon="lucide:loader-circle"
                            width={16}
                            height={16}
                            className="animate-spin text-iris-primary"
                        />
                        <span>{statusText || "Asisten analitik sedang mengetik..."}</span>
                    </div>
                )}

                {/* Toolbar aksi: Salin, Buat ulang, Unduh CSV */}
                {showToolbar && (
                    <div className="flex flex-wrap items-center gap-1 pt-1">
                        {message.content.trim() !== "" && (
                            <IrisButton
                                type="button"
                                variant="ghost"
                                onClick={() => void handleCopy()}
                                aria-label="Salin jawaban"
                                className="px-3"
                            >
                                <Icon
                                    icon={copied ? "lucide:check" : "lucide:copy"}
                                    width={16}
                                    height={16}
                                    className={copied ? "text-iris-success" : undefined}
                                />
                                <span>{copied ? "Tersalin" : "Salin"}</span>
                            </IrisButton>
                        )}

                        {onRegenerate && (
                            <IrisButton
                                type="button"
                                variant="ghost"
                                disabled={disableActions}
                                onClick={() => onRegenerate(message.id)}
                                aria-label="Buat ulang jawaban"
                                className="px-3"
                            >
                                <Icon icon="lucide:refresh-cw" width={16} height={16} />
                                <span>Buat ulang</span>
                            </IrisButton>
                        )}

                        {hasCsvData && message.report && (
                            <IrisButton
                                type="button"
                                variant="ghost"
                                onClick={() => exportSalesReportCsv(message.report!)}
                                aria-label="Unduh laporan CSV"
                                className="px-3"
                            >
                                <Icon icon="lucide:download" width={16} height={16} />
                                <span>Unduh CSV</span>
                            </IrisButton>
                        )}
                    </div>
                )}
            </div>
        </article>
    );
};

export default ChatMessage;
