import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { Header, Sidebar } from "../../components";
import ChatInput from "../../components/chat/ChatInput";
import {
    IrisButton,
    IrisEmptyState,
    IrisErrorState,
    IrisLoadingState,
} from "../../components/chat/IrisChatUi";
import ChatMessage from "../../components/chat/ChatMessage";
import QuotaUsageBar, { QuotaAlert } from "../../components/chat/QuotaUsageBar";
import Dialog from "../../components/layout/Dialog";
import {
    ChatRateLimitError,
    deleteChatSession,
    getAgentQuota,
    getChatHistory,
    getChatSessions,
    renameChatSession,
    streamChat,
} from "../../services/chat";
import type {
    AiQuotaStatus,
    ChatMessageData,
    ChatSession,
    SalesReportPayload,
} from "../../services/chat";
import { useAuth } from "../../context/AuthContext";
import { toApiError } from "../../services/api";

const EXAMPLE_PROMPTS = [
    {
        label: "Penjualan hari ini",
        icon: "lucide:bar-chart-3",
    },
    {
        label: "Produk terlaris 7 hari terakhir",
        icon: "lucide:award",
    },
    {
        label: "Jam tersibuk minggu ini",
        icon: "lucide:clock",
    },
    {
        label: "Produk dengan margin rendah",
        icon: "lucide:percent",
    },
];

function createMessageId(): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const IrisAI = () => {
    const { user } = useAuth();
    const sessionKey = `iris_session_id_${user?._id ?? "guest"}`;
    const draftKey = `iris_draft_${user?._id ?? "guest"}`;
    const historyOpenKey = `iris_history_open_${user?._id ?? "guest"}`;

    const [hide, setHide] = useState(false);
    const [mobileNavOpen, setMobileNavOpen] = useState(false);
    const [messages, setMessages] = useState<ChatMessageData[]>([]);
    const [input, setInput] = useState(() => localStorage.getItem(draftKey) ?? "");
    const [quota, setQuota] = useState<AiQuotaStatus | null>(null);
    const [quotaLoadError, setQuotaLoadError] = useState(false);
    const [isDesktopViewport, setIsDesktopViewport] = useState(() =>
        window.matchMedia("(min-width: 1024px)").matches,
    );
    const [desktopHistoryOpenPreference, setDesktopHistoryOpenPreference] = useState<
        boolean | null
    >(() => {
        const savedPreference = localStorage.getItem(historyOpenKey);
        return savedPreference === null ? null : savedPreference === "true";
    });
    const desktopHistoryOpen = desktopHistoryOpenPreference ?? isDesktopViewport;
    const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
    const [isStreaming, setIsStreaming] = useState(false);
    const [statusText, setStatusText] = useState("");
    const [initializing, setInitializing] = useState(false);
    const [historyError, setHistoryError] = useState("");
    const [sessionId, setSessionId] = useState<string | null>(() =>
        localStorage.getItem(sessionKey),
    );

    // Multi-session state
    const [sessions, setSessions] = useState<ChatSession[]>([]);
    const [sessionsLoading, setSessionsLoading] = useState(true);
    const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
    const [editingTitle, setEditingTitle] = useState("");
    const [sessionActionError, setSessionActionError] = useState("");
    const [deleteSessionId, setDeleteSessionId] = useState<string | null>(null);
    const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
    const [deleteSessionError, setDeleteSessionError] = useState("");

    // Smart auto-scroll state
    const [showScrollToBottom, setShowScrollToBottom] = useState(false);
    const scrollAreaRef = useRef<HTMLDivElement>(null);
    const bottomRef = useRef<HTMLDivElement>(null);
    const isNearBottomRef = useRef(true);
    const sessionPanelRef = useRef<HTMLElement>(null);
    const desktopHistoryOpenButtonRef = useRef<HTMLButtonElement>(null);
    const desktopHistoryCloseButtonRef = useRef<HTMLButtonElement>(null);
    const pendingDesktopHistoryFocusRef = useRef<boolean | null>(null);
    const abortControllerRef = useRef<AbortController | null>(null);

    const handleClick = () => {
        if (window.matchMedia("(min-width: 768px)").matches) {
            setHide((current) => !current);
        } else {
            setMobileNavOpen((current) => !current);
        }
    };

    const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
        bottomRef.current?.scrollIntoView({ behavior });
        isNearBottomRef.current = true;
        setShowScrollToBottom(false);
    }, []);

    const handleMessagesScroll = () => {
        const el = scrollAreaRef.current;
        if (!el) return;
        const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
        const nearBottom = distanceFromBottom <= 100;
        isNearBottomRef.current = nearBottom;
        setShowScrollToBottom(!nearBottom);
    };

    const loadSessions = useCallback(async () => {
        setSessionsLoading(true);
        try {
            const list = await getChatSessions();
            setSessions(list);
        } catch {
            // Biarkan daftar sesi kosong jika gagal dimuat
        } finally {
            setSessionsLoading(false);
        }
    }, []);

    const loadQuota = useCallback(async (): Promise<AiQuotaStatus | null> => {
        try {
            const status = await getAgentQuota();
            setQuota(status);
            setQuotaLoadError(false);
            return status;
        } catch (error) {
            console.error("Gagal memuat status kuota asisten analitik.", error);
            setQuotaLoadError(true);
            return null;
        }
    }, []);

    const refreshQuotaAfterStream = useCallback(async () => {
        let status = await loadQuota();
        let attempts = 0;
        while (status && status.active_requests > 0 && attempts < 120) {
            await new Promise<void>((resolve) => window.setTimeout(resolve, 250));
            status = await loadQuota();
            attempts += 1;
        }
    }, [loadQuota]);

    useEffect(() => {
        void loadSessions();
        void loadQuota();
    }, [loadSessions, loadQuota]);

    // Simpan draf ke localStorage agar tidak hilang saat reload atau error 429
    const handleInputChange = useCallback(
        (nextValue: string) => {
            setInput(nextValue);
            if (nextValue === "") {
                localStorage.removeItem(draftKey);
            } else {
                localStorage.setItem(draftKey, nextValue);
            }
        },
        [draftKey],
    );

    useEffect(() => {
        const media = window.matchMedia("(min-width: 1024px)");
        const updateViewport = (event: MediaQueryListEvent) => {
            setIsDesktopViewport(event.matches);
            if (event.matches) setMobileHistoryOpen(false);
        };
        media.addEventListener("change", updateViewport);
        return () => media.removeEventListener("change", updateViewport);
    }, []);

    useEffect(() => {
        if (desktopHistoryOpenPreference !== null) {
            localStorage.setItem(historyOpenKey, String(desktopHistoryOpenPreference));
        }
    }, [desktopHistoryOpenPreference, historyOpenKey]);

    useEffect(() => {
        const shouldFocusCloseButton = pendingDesktopHistoryFocusRef.current;
        if (shouldFocusCloseButton === null) return;

        pendingDesktopHistoryFocusRef.current = null;
        (
            shouldFocusCloseButton
                ? desktopHistoryCloseButtonRef
                : desktopHistoryOpenButtonRef
        ).current?.focus();
    }, [desktopHistoryOpen]);

    useEffect(() => {
        if (!mobileHistoryOpen || isDesktopViewport) return;

        const panel = sessionPanelRef.current;
        const previousFocus =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";

        const getFocusable = () =>
            Array.from(
                panel?.querySelectorAll<HTMLElement>(
                    "a[href],button:not([disabled]),input:not([disabled]),[tabindex]:not([tabindex='-1'])",
                ) ?? [],
            );
        const frame = window.requestAnimationFrame(() => {
            panel?.querySelector<HTMLElement>("[data-session-close]")?.focus();
        });
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.preventDefault();
                setMobileHistoryOpen(false);
                return;
            }
            if (event.key !== "Tab") return;
            const focusable = getFocusable();
            if (focusable.length === 0) {
                event.preventDefault();
                return;
            }
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (
                event.shiftKey &&
                (document.activeElement === first || !panel?.contains(document.activeElement))
            ) {
                event.preventDefault();
                last.focus();
            } else if (
                !event.shiftKey &&
                (document.activeElement === last || !panel?.contains(document.activeElement))
            ) {
                event.preventDefault();
                first.focus();
            }
        };
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            window.cancelAnimationFrame(frame);
            document.removeEventListener("keydown", handleKeyDown);
            document.body.style.overflow = previousOverflow;
            if (previousFocus?.isConnected && previousFocus.getClientRects().length > 0) {
                previousFocus.focus();
            }
        };
    }, [mobileHistoryOpen, isDesktopViewport]);

    const abortActiveStream = useCallback(() => {
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
            abortControllerRef.current = null;
        }
    }, []);

    useEffect(() => {
        return () => abortActiveStream();
    }, [abortActiveStream]);

    const loadHistoryForSession = useCallback(
        async (targetSessionId: string) => {
            abortActiveStream();
            setIsStreaming(false);
            setStatusText("");
            setSessionId(targetSessionId);
            localStorage.setItem(sessionKey, targetSessionId);
            setInitializing(true);
            setHistoryError("");

            try {
                const response = await getChatHistory(targetSessionId);
                setMessages(
                    response.messages
                        .filter(
                            (message) =>
                                message.text.trim() !== "" || Boolean(message.report),
                        )
                        .map((message) => ({
                            id: message._id || createMessageId(),
                            role: message.sender === "agent" ? "assistant" : "user",
                            content: message.text,
                            report: message.report ?? null,
                        })),
                );
                isNearBottomRef.current = true;
                setShowScrollToBottom(false);
                window.requestAnimationFrame(() => {
                    bottomRef.current?.scrollIntoView({ behavior: "auto" });
                });
            } catch (err) {
                const apiError = toApiError(err);
                if (apiError.status === 404) {
                    localStorage.removeItem(sessionKey);
                    setSessionId(null);
                    setMessages([]);
                } else {
                    setHistoryError(apiError.message);
                }
            } finally {
                setInitializing(false);
            }
        },
        [sessionKey, abortActiveStream],
    );

    // Muat riwayat sesi terakhir bila ada saat pertama kali dibuka.
    useEffect(() => {
        const stored = localStorage.getItem(sessionKey);
        if (!stored) {
            setSessionId(null);
            setMessages([]);
            return;
        }
        void loadHistoryForSession(stored);
    }, [sessionKey, loadHistoryForSession]);

    // Smart auto-scroll hanya jika user sedang berada di dekat bawah
    useEffect(() => {
        if (isNearBottomRef.current) {
            bottomRef.current?.scrollIntoView({ behavior: isStreaming ? "auto" : "smooth" });
        }
    }, [messages, isStreaming, statusText]);

    const handleNewChat = () => {
        abortActiveStream();
        setIsStreaming(false);
        setStatusText("");
        localStorage.removeItem(sessionKey);
        setSessionId(null);
        setMessages([]);
        setHistoryError("");
        setSessionActionError("");
        setShowScrollToBottom(false);
        isNearBottomRef.current = true;
        setMobileHistoryOpen(false);
    };

    const handleSelectSession = (targetSessionId: string) => {
        if (!isDesktopViewport) setMobileHistoryOpen(false);
        if (targetSessionId === sessionId && !historyError) return;
        setSessionActionError("");
        void loadHistoryForSession(targetSessionId);
    };

    const startRename = (session: ChatSession) => {
        setEditingSessionId(session.session_id);
        setEditingTitle(session.title);
        setSessionActionError("");
    };

    const cancelRename = () => {
        setEditingSessionId(null);
        setEditingTitle("");
    };

    const commitRename = async (targetSessionId: string) => {
        const trimmed = editingTitle.trim();
        const previous = sessions.find((s) => s.session_id === targetSessionId);
        setEditingSessionId(null);

        if (!trimmed || !previous || trimmed === previous.title) {
            return;
        }

        setSessions((prev) =>
            prev.map((s) => (s.session_id === targetSessionId ? { ...s, title: trimmed } : s)),
        );

        try {
            const updated = await renameChatSession(targetSessionId, trimmed);
            setSessions((prev) =>
                prev.map((s) =>
                    s.session_id === targetSessionId ? { ...s, title: updated.title } : s,
                ),
            );
        } catch (err) {
            setSessions((prev) =>
                prev.map((s) =>
                    s.session_id === targetSessionId ? { ...s, title: previous.title } : s,
                ),
            );
            setSessionActionError(toApiError(err).message);
        }
    };

    const handleDeleteSession = async (targetSessionId: string) => {
        if (deletingSessionId) return;
        setSessionActionError("");
        setDeleteSessionError("");
        setDeletingSessionId(targetSessionId);
        try {
            await deleteChatSession(targetSessionId);
            setSessions((prev) => prev.filter((s) => s.session_id !== targetSessionId));
            setDeleteSessionId(null);
            if (sessionId === targetSessionId) {
                handleNewChat();
            }
        } catch (err) {
            const message = toApiError(err).message;
            setSessionActionError(message);
            setDeleteSessionError(message);
        } finally {
            setDeletingSessionId(null);
        }
    };

    const syncSessionEntry = useCallback(
        (targetSessionId: string, title: string, previewText: string) => {
            const nowIso = new Date().toISOString();
            setSessions((prev) => {
                const updatedSession: ChatSession = {
                    session_id: targetSessionId,
                    title: title || "Chat baru",
                    last_message_preview: previewText.slice(0, 60),
                    updated_at: nowIso,
                };
                const filtered = prev.filter((s) => s.session_id !== targetSessionId);
                return [updatedSession, ...filtered];
            });
        },
        [],
    );

    const runAssistantStream = useCallback(
        async (promptText: string, assistantMessageId: string) => {
            abortActiveStream();
            const controller = new AbortController();
            abortControllerRef.current = controller;

            setIsStreaming(true);
            setStatusText("Memahami pertanyaan...");
            isNearBottomRef.current = true;
            setShowScrollToBottom(false);

            let accumulatedText = "";
            let latestReport: SalesReportPayload | null = null;

            try {
                await streamChat(
                    promptText,
                    sessionId,
                    {
                        onStatus: (msg) => {
                            setStatusText(msg);
                        },
                        onReport: (report) => {
                            latestReport = report;
                            setMessages((prev) =>
                                prev.map((m) =>
                                    m.id === assistantMessageId ? { ...m, report } : m,
                                ),
                            );
                        },
                        onDelta: (chunk) => {
                            accumulatedText += chunk;
                            setMessages((prev) =>
                                prev.map((m) =>
                                    m.id === assistantMessageId
                                        ? { ...m, content: accumulatedText }
                                        : m,
                                ),
                            );
                        },
                        onQuota: (nextQuota) => setQuota(nextQuota),
                        onDone: (payload) => {
                            const finalText = payload.reply || accumulatedText;
                            const finalReport = payload.report ?? latestReport;
                            if (payload.quota) {
                                setQuota(payload.quota);
                            } else {
                                void loadQuota();
                            }
                            if (payload.session_id) {
                                setSessionId(payload.session_id);
                                localStorage.setItem(sessionKey, payload.session_id);
                                syncSessionEntry(
                                    payload.session_id,
                                    payload.title,
                                    finalText || finalReport?.title || "",
                                );
                            }
                            setMessages((prev) =>
                                prev.map((m) =>
                                    m.id === assistantMessageId
                                        ? {
                                              ...m,
                                              content: finalText,
                                              report: finalReport,
                                              isStreaming: false,
                                              error: null,
                                          }
                                        : m,
                                ),
                            );
                        },
                    },
                    controller.signal,
                );
            } catch (err) {
                if (controller.signal.aborted) {
                    setMessages((prev) =>
                        prev.map((m) =>
                            m.id === assistantMessageId
                                ? {
                                      ...m,
                                      content:
                                          m.content.trim() !== ""
                                              ? m.content
                                              : "_Jawaban dihentikan._",
                                      isStreaming: false,
                                  }
                                : m,
                        ),
                    );
                    void refreshQuotaAfterStream();
                } else {
                    if (err instanceof ChatRateLimitError) {
                        if (err.quota) {
                            setQuota(err.quota);
                        } else {
                            void refreshQuotaAfterStream();
                        }
                        // Pertahankan draf user bila ditolak 429
                        setInput(promptText);
                        localStorage.setItem(draftKey, promptText);
                    } else {
                        void refreshQuotaAfterStream();
                    }
                    const errorMessage =
                        err instanceof Error && err.message
                            ? err.message
                            : "Maaf, jawaban gagal dimuat. Silakan coba lagi.";
                    setMessages((prev) =>
                        prev.map((m) =>
                            m.id === assistantMessageId
                                ? {
                                      ...m,
                                      isStreaming: false,
                                      error: errorMessage,
                                  }
                                : m,
                        ),
                    );
                }
            } finally {
                if (abortControllerRef.current === controller) {
                    abortControllerRef.current = null;
                }
                setIsStreaming(false);
                setStatusText("");
            }
        },
        [
            abortActiveStream,
            draftKey,
            loadQuota,
            refreshQuotaAfterStream,
            sessionId,
            sessionKey,
            syncSessionEntry,
        ],
    );

    const submitPrompt = useCallback(
        (rawText: string) => {
            const text = rawText.trim();
            if (!text || isStreaming || quota?.blocked_100) return;

            const userMessageId = createMessageId();
            const assistantMessageId = createMessageId();

            setInput("");
            localStorage.removeItem(draftKey);
            setMessages((prev) => [
                ...prev,
                { id: userMessageId, role: "user", content: text },
                {
                    id: assistantMessageId,
                    role: "assistant",
                    content: "",
                    report: null,
                    error: null,
                    isStreaming: true,
                },
            ]);

            void runAssistantStream(text, assistantMessageId);
        },
        [draftKey, isStreaming, quota?.blocked_100, runAssistantStream],
    );

    const handleSend = () => {
        submitPrompt(input);
    };

    const handleStop = () => {
        abortActiveStream();
    };

    const updateDesktopHistoryOpen = (open: boolean) => {
        pendingDesktopHistoryFocusRef.current = open;
        setDesktopHistoryOpenPreference(open);
    };

    const handleRegenerateOrRetry = useCallback(
        (targetAssistantId: string) => {
            if (isStreaming || quota?.blocked_100) return;
            const targetIndex = messages.findIndex((m) => m.id === targetAssistantId);
            if (targetIndex === -1) return;

            // Cari pesan user terakhir sebelum pesan assistant ini
            let precedingUserText = "";
            for (let i = targetIndex - 1; i >= 0; i--) {
                if (messages[i].role === "user") {
                    precedingUserText = messages[i].content;
                    break;
                }
            }
            if (!precedingUserText.trim()) return;

            setMessages((prev) =>
                prev.map((m) =>
                    m.id === targetAssistantId
                        ? {
                              ...m,
                              content: "",
                              report: null,
                              error: null,
                              isStreaming: true,
                          }
                        : m,
                ),
            );

            void runAssistantStream(precedingUserText, targetAssistantId);
        },
        [isStreaming, messages, quota?.blocked_100, runAssistantStream],
    );

    const isEmpty = messages.length === 0;

    return (
        <div className="flex min-h-dvh min-w-0 bg-iris-surface-muted">
            {/* Sidebar */}
            <Sidebar
                hide={hide}
                mobileOpen={mobileNavOpen}
                onMobileNavigate={() => setMobileNavOpen(false)}
                page={4}
            />

            <div className="flex h-dvh min-w-0 flex-1 flex-col">
                {/* Header */}
                <Header
                    hide={hide}
                    mobileOpen={mobileNavOpen}
                    handleClick={handleClick}
                    compact
                    actions={
                        <div className="ml-auto flex min-w-0 items-center gap-1">
                            <IrisButton
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => setMobileHistoryOpen((current) => !current)}
                                id="session-history-toggle"
                                aria-label={mobileHistoryOpen ? "Tutup riwayat" : "Buka riwayat"}
                                aria-controls="session-history"
                                aria-expanded={mobileHistoryOpen}
                                title={mobileHistoryOpen ? "Tutup riwayat" : "Buka riwayat"}
                                className="shrink-0 lg:hidden"
                            >
                                <Icon
                                    icon="lucide:history"
                                    width={20}
                                    height={20}
                                    aria-hidden="true"
                                />
                            </IrisButton>
                            <QuotaUsageBar
                                quota={quota}
                                loadError={quotaLoadError}
                                onRetry={loadQuota}
                            />
                            <IrisButton
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={handleNewChat}
                                aria-label="Chat baru"
                                title="Chat baru"
                                className="shrink-0 lg:hidden"
                            >
                                <Icon icon="lucide:plus" width={20} height={20} aria-hidden="true" />
                            </IrisButton>
                        </div>
                    }
                />

                <div className="flex min-h-0 min-w-0 flex-1">
                    {/* Panel Riwayat Sesi */}
                    {!isDesktopViewport && (
                        <button
                            type="button"
                            aria-label="Tutup riwayat"
                            title="Tutup riwayat"
                            onClick={() => setMobileHistoryOpen(false)}
                            aria-hidden={!mobileHistoryOpen}
                            inert={!mobileHistoryOpen}
                            className={`fixed inset-0 z-30 bg-iris-backdrop transition-opacity duration-200 motion-reduce:transition-none lg:hidden ${
                                mobileHistoryOpen
                                    ? "opacity-100"
                                    : "pointer-events-none opacity-0"
                            }`}
                        />
                    )}
                    <aside
                        id="session-history"
                        ref={sessionPanelRef}
                        aria-label="Riwayat chat"
                        aria-hidden={isDesktopViewport ? !desktopHistoryOpen : !mobileHistoryOpen}
                        inert={isDesktopViewport ? !desktopHistoryOpen : !mobileHistoryOpen}
                        className={`fixed inset-y-0 left-0 z-40 flex h-dvh w-[min(20rem,85vw)] min-h-0 flex-col border-r border-iris-border bg-iris-surface pt-[calc(3.5rem+env(safe-area-inset-top))] shadow-xl transition-[transform,width,opacity] duration-200 ease-in-out motion-reduce:transition-none lg:relative lg:inset-auto lg:z-auto lg:h-full lg:shrink-0 lg:overflow-hidden lg:border-r lg:bg-iris-surface-muted lg:pt-0 lg:shadow-none lg:transition-[width,opacity] lg:motion-reduce:transition-none ${
                            mobileHistoryOpen
                                ? "translate-x-0"
                                : "pointer-events-none -translate-x-full lg:pointer-events-auto lg:translate-x-0"
                        } ${
                            desktopHistoryOpen
                                ? "lg:w-72 lg:translate-x-0 lg:opacity-100"
                                : "lg:w-0 lg:translate-x-0 lg:border-r-0 lg:opacity-0"
                        }`}
                    >
                        <div className="flex h-full w-full min-w-0 flex-col lg:w-72 lg:shrink-0">
                                <div className="flex items-center justify-between gap-2 border-b border-iris-border p-3">
                                    <IrisButton
                                        type="button"
                                        onClick={handleNewChat}
                                        aria-label="Chat baru"
                                        title="Chat baru"
                                        className="min-h-11 flex-1 justify-center"
                                    >
                                        <Icon icon="lucide:plus" width={20} height={20} />
                                        <span>Chat baru</span>
                                    </IrisButton>
                                    <IrisButton
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        onClick={() => {
                                            if (isDesktopViewport) {
                                                updateDesktopHistoryOpen(false);
                                            } else {
                                                setMobileHistoryOpen(false);
                                            }
                                        }}
                                        ref={desktopHistoryCloseButtonRef}
                                        data-session-close
                                        aria-label="Tutup riwayat"
                                        title="Tutup riwayat"
                                        className="shrink-0"
                                    >
                                        <Icon
                                            icon="lucide:panel-left-close"
                                            width={20}
                                            height={20}
                                            aria-hidden="true"
                                        />
                                    </IrisButton>
                                </div>

                                {sessionActionError && (
                                    <div
                                        role="alert"
                                        className="break-words border-b border-iris-danger-border bg-iris-danger-subtle px-3 py-2 text-xs text-iris-danger-foreground [overflow-wrap:anywhere]"
                                    >
                                        {sessionActionError}
                                    </div>
                                )}

                                <div className="flex-1 space-y-1 overflow-y-auto p-2">
                                    {sessionsLoading ? (
                                        <div
                                            role="status"
                                            aria-live="polite"
                                            className="flex items-center gap-2 px-3 py-4 text-sm text-iris-muted"
                                        >
                                            <Icon
                                                icon="lucide:loader-circle"
                                                width={16}
                                                height={16}
                                                className="animate-spin text-iris-primary"
                                                aria-hidden="true"
                                            />
                                            <span>Memuat riwayat chat...</span>
                                        </div>
                                    ) : sessions.length === 0 ? (
                                        <IrisEmptyState
                                            message="Belum ada riwayat chat."
                                            compact
                                        />
                                    ) : (
                                        sessions.map((session) => {
                                            const isActive = session.session_id === sessionId;
                                            const isEditing =
                                                editingSessionId === session.session_id;

                                            return (
                                                <div
                                                    key={session.session_id}
                                                    className={`group flex min-w-0 items-center gap-1 rounded-lg px-3 py-2 text-sm transition-colors ${
                                                        isActive
                                                            ? "bg-iris-primary-subtle font-semibold text-iris-primary"
                                                            : "text-iris-foreground hover:bg-iris-surface-hover"
                                                    }`}
                                                >
                                                    {isEditing ? (
                                                        <input
                                                            type="text"
                                                            value={editingTitle}
                                                            autoFocus
                                                            maxLength={100}
                                                            aria-label="Ubah judul chat"
                                                            onChange={(e) =>
                                                                setEditingTitle(e.target.value)
                                                            }
                                                            onBlur={() =>
                                                                void commitRename(
                                                                    session.session_id,
                                                                )
                                                            }
                                                            onKeyDown={(e) => {
                                                                if (e.key === "Enter") {
                                                                    e.preventDefault();
                                                                    void commitRename(
                                                                        session.session_id,
                                                                    );
                                                                } else if (e.key === "Escape") {
                                                                    e.preventDefault();
                                                                    cancelRename();
                                                                }
                                                            }}
                                                            className="min-h-11 w-full rounded-lg border border-iris-primary bg-iris-surface px-3 py-2 text-sm text-iris-foreground outline-none focus-visible:outline-2 focus-visible:outline-iris-primary lg:min-h-10"
                                                        />
                                                    ) : (
                                                        <>
                                                            <IrisButton
                                                                type="button"
                                                                variant="ghost"
                                                                onClick={() =>
                                                                    handleSelectSession(
                                                                        session.session_id,
                                                                    )
                                                                }
                                                                title={session.title}
                                                                className="h-auto min-w-0 flex-1 flex-col items-start justify-center gap-1 overflow-hidden px-0 text-left"
                                                            >
                                                                <p className="w-full truncate">
                                                                    {session.title}
                                                                </p>
                                                                {session.last_message_preview && (
                                                                    <p className="w-full truncate text-xs font-normal text-iris-muted">
                                                                        {session.last_message_preview}
                                                                    </p>
                                                                )}
                                                            </IrisButton>

                                                            <div className="flex shrink-0 items-center gap-1 lg:opacity-0 lg:transition-opacity lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
                                                                <IrisButton
                                                                    type="button"
                                                                    variant="ghost"
                                                                    size="icon"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        startRename(session);
                                                                    }}
                                                                    aria-label={`Ubah judul chat: ${session.title}`}
                                                                    title={`Ubah judul chat: ${session.title}`}
                                                                    className="shrink-0"
                                                                >
                                                                    <Icon
                                                                        icon="lucide:pencil"
                                                                        width={16}
                                                                        height={16}
                                                                        aria-hidden="true"
                                                                    />
                                                                </IrisButton>
                                                                <IrisButton
                                                                    type="button"
                                                                    variant="ghost"
                                                                    size="icon"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        setDeleteSessionError("");
                                                                        setDeleteSessionId(session.session_id);
                                                                    }}
                                                                    aria-label={`Hapus chat: ${session.title}`}
                                                                    title={`Hapus chat: ${session.title}`}
                                                                    className="shrink-0 text-iris-danger hover:bg-iris-danger-subtle hover:text-iris-danger"
                                                                >
                                                                    <Icon
                                                                        icon="lucide:trash-2"
                                                                        width={16}
                                                                        height={16}
                                                                        aria-hidden="true"
                                                                    />
                                                                </IrisButton>
                                                            </div>
                                                        </>
                                                    )}
                                                </div>
                                            );
                                        })
                                    )}
                                </div>
                        </div>
                    </aside>

                    {/* Area Chat Utama */}
                    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
                        {isDesktopViewport && !desktopHistoryOpen && (
                            <div className="flex min-h-14 shrink-0 items-center gap-2 border-b border-iris-border bg-iris-surface-muted px-3 sm:px-5">
                                <IrisButton
                                    type="button"
                                    variant="outline"
                                    onClick={() => updateDesktopHistoryOpen(true)}
                                    ref={desktopHistoryOpenButtonRef}
                                    id="session-history-open"
                                    aria-label="Buka riwayat"
                                    aria-controls="session-history"
                                    aria-expanded={false}
                                    title="Buka riwayat"
                                >
                                    <Icon icon="lucide:history" width={20} height={20} aria-hidden="true" />
                                    <span>Buka riwayat</span>
                                </IrisButton>
                                <IrisButton
                                    type="button"
                                    variant="ghost"
                                    onClick={handleNewChat}
                                    aria-label="Chat baru"
                                    title="Chat baru"
                                >
                                    <Icon icon="lucide:plus" width={20} height={20} aria-hidden="true" />
                                    <span>Chat baru</span>
                                </IrisButton>
                            </div>
                        )}

                        {initializing ? (
                            <IrisLoadingState label="Memuat riwayat chat..." />
                        ) : historyError ? (
                            <IrisErrorState
                                message={historyError}
                                onRetry={() => {
                                    setHistoryError("");
                                    if (sessionId) {
                                        void loadHistoryForSession(sessionId);
                                    }
                                }}
                            />
                        ) : isEmpty ? (
                            /* State Chat Kosong */
                            <main className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-8 sm:px-7">
                                <div className="flex w-full max-w-3xl flex-col items-center gap-6">
                                    <div className="flex flex-col items-center gap-3 text-center">
                                        <div className="flex size-12 items-center justify-center rounded-xl border border-iris-primary-border bg-iris-primary-subtle shadow-xs">
                                            <img
                                                src="/logo.png"
                                                alt=""
                                                className="size-7 object-contain"
                                            />
                                        </div>
                                        <h1 className="text-xl font-bold text-iris-foreground-strong sm:text-3xl">
                                            Halo, mau bahas apa hari ini?
                                        </h1>
                                        <p className="max-w-lg text-sm text-iris-muted">
                                            Tanyakan laporan penjualan, produk terlaris, jam tersibuk, atau temuan tentang kafe kamu berdasarkan transaksi.
                                        </p>
                                    </div>

                                    <div
                                        className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2"
                                        role="group"
                                        aria-label="Contoh pertanyaan"
                                    >
                                        {EXAMPLE_PROMPTS.map((item) => (
                                            <IrisButton
                                                key={item.label}
                                                type="button"
                                                variant="outline"
                                                disabled={Boolean(quota?.blocked_100)}
                                                onClick={() => submitPrompt(item.label)}
                                                className="h-auto min-h-11 justify-start gap-3 px-4 py-3 text-left font-medium shadow-2xs"
                                            >
                                                <Icon
                                                    icon={item.icon}
                                                    width={20}
                                                    height={20}
                                                    className="shrink-0 text-iris-primary"
                                                    aria-hidden="true"
                                                />
                                                <span className="truncate">{item.label}</span>
                                            </IrisButton>
                                        ))}
                                    </div>

                                    <QuotaAlert quota={quota} />
                                    <ChatInput
                                        value={input}
                                        onChange={handleInputChange}
                                        onSubmit={handleSend}
                                        onStop={handleStop}
                                        isStreaming={isStreaming}
                                        quotaBlocked={Boolean(quota?.blocked_100)}
                                        maxChars={quota?.limits.max_input_chars ?? 2000}
                                    />
                                </div>
                            </main>
                        ) : (
                            /* State Chat Aktif */
                            <main className="relative flex min-h-0 min-w-0 flex-1 flex-col">
                                <div
                                    ref={scrollAreaRef}
                                    onScroll={handleMessagesScroll}
                                    className="flex-1 overflow-y-auto"
                                >
                                    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-5 sm:gap-8 sm:px-6 sm:py-8">
                                        {messages.map((message) => (
                                            <ChatMessage
                                                key={message.id}
                                                message={message}
                                                statusText={
                                                    message.isStreaming ? statusText : undefined
                                                }
                                                onRegenerate={handleRegenerateOrRetry}
                                                onRetry={handleRegenerateOrRetry}
                                                onFollowUp={submitPrompt}
                                                disableActions={isStreaming || Boolean(quota?.blocked_100)}
                                            />
                                        ))}
                                        <div ref={bottomRef} className="h-1" />
                                    </div>
                                </div>

                                {showScrollToBottom && (
                                    <div className="pointer-events-none absolute inset-x-0 bottom-24 z-10 flex justify-center sm:bottom-28">
                                        <IrisButton
                                            type="button"
                                            variant="outline"
                                            onClick={() => scrollToBottom("smooth")}
                                            aria-label="Gulir ke bawah"
                                            className="pointer-events-auto rounded-lg border-iris-border bg-iris-surface px-4 shadow-md backdrop-blur-xs"
                                        >
                                            <Icon icon="lucide:arrow-down" width={20} height={20} />
                                            <span>Ke bawah</span>
                                        </IrisButton>
                                    </div>
                                )}

                                <div className="flex justify-center border-t border-iris-border bg-iris-surface-muted px-3 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] backdrop-blur-xs sm:px-6 sm:pb-5">
                                    <div className="w-full max-w-3xl">
                                        <QuotaAlert quota={quota} />
                                        <ChatInput
                                            value={input}
                                            onChange={handleInputChange}
                                            onSubmit={handleSend}
                                            onStop={handleStop}
                                            isStreaming={isStreaming}
                                            quotaBlocked={Boolean(quota?.blocked_100)}
                                            maxChars={quota?.limits.max_input_chars ?? 2000}
                                        />
                                    </div>
                                </div>
                            </main>
                        )}
                    </div>
                </div>
                <Dialog
                    open={deleteSessionId !== null}
                    onClose={() => {
                        if (!deletingSessionId) {
                            setDeleteSessionId(null);
                            setDeleteSessionError("");
                        }
                    }}
                    labelledBy="iris-delete-chat-title"
                    placement={isDesktopViewport ? "center" : "bottom"}
                    closeOnBackdrop={!deletingSessionId}
                    backdropStyle={{ backgroundColor: "var(--color-iris-backdrop)" }}
                    className="w-full max-w-md"
                >
                    <section className="space-y-4 rounded-xl border border-iris-border bg-iris-surface p-6 text-iris-foreground shadow-xl">
                        <div className="space-y-2">
                            <h2
                                id="iris-delete-chat-title"
                                className="text-base font-bold text-iris-foreground-strong"
                            >
                                Hapus chat?
                            </h2>
                            <p className="text-sm text-iris-muted">
                                Riwayat chat ini akan dihapus dan tidak bisa dipulihkan.
                            </p>
                        </div>
                        {deleteSessionError && (
                            <p
                                role="alert"
                                className="rounded-lg border border-iris-danger-border bg-iris-danger-subtle px-3 py-2 text-sm text-iris-danger-foreground"
                            >
                                {deleteSessionError}
                            </p>
                        )}
                        <div className="flex flex-col-reverse justify-end gap-2 sm:flex-row">
                            <IrisButton
                                type="button"
                                variant="outline"
                                disabled={Boolean(deletingSessionId)}
                                onClick={() => setDeleteSessionId(null)}
                                className="sm:min-w-24"
                            >
                                Batal
                            </IrisButton>
                            <IrisButton
                                type="button"
                                variant="destructive"
                                disabled={Boolean(deletingSessionId)}
                                onClick={() => {
                                    if (deleteSessionId) void handleDeleteSession(deleteSessionId);
                                }}
                                className="sm:min-w-24"
                            >
                                {deletingSessionId ? "Menghapus..." : "Hapus chat"}
                            </IrisButton>
                        </div>
                    </section>
                </Dialog>
            </div>
        </div>
    );
};

export default IrisAI;
