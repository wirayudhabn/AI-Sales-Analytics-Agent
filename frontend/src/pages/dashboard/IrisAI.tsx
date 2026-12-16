import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { ErrorState, Header, LoadingState, Sidebar } from "../../components";
import ChatInput from "../../components/chat/ChatInput";
import ChatMessage from "../../components/chat/ChatMessage";
import QuotaUsageBar, { QuotaAlert } from "../../components/chat/QuotaUsageBar";
import { Button } from "../../components/ui/button";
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

    const [hide, setHide] = useState(false);
    const [mobileNavOpen, setMobileNavOpen] = useState(false);
    const [messages, setMessages] = useState<ChatMessageData[]>([]);
    const [input, setInput] = useState(() => localStorage.getItem(draftKey) ?? "");
    const [quota, setQuota] = useState<AiQuotaStatus | null>(null);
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
    const [showSessions, setShowSessions] = useState(() =>
        window.matchMedia("(min-width: 1024px)").matches,
    );
    const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
    const [editingTitle, setEditingTitle] = useState("");
    const [sessionActionError, setSessionActionError] = useState("");

    // Smart auto-scroll state
    const [showScrollToBottom, setShowScrollToBottom] = useState(false);
    const scrollAreaRef = useRef<HTMLDivElement>(null);
    const bottomRef = useRef<HTMLDivElement>(null);
    const isNearBottomRef = useRef(true);
    const sessionPanelRef = useRef<HTMLElement>(null);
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
            return status;
        } catch (error) {
            console.error("Gagal memuat status kuota Iris AI.", error);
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
        const updatePanelForViewport = (event: MediaQueryListEvent) => {
            setShowSessions(event.matches);
        };
        media.addEventListener("change", updatePanelForViewport);
        return () => media.removeEventListener("change", updatePanelForViewport);
    }, []);

    useEffect(() => {
        if (!showSessions || window.matchMedia("(min-width: 1024px)").matches) return;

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
                setShowSessions(false);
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
            if (previousFocus?.isConnected) previousFocus.focus();
        };
    }, [showSessions]);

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
        if (!window.matchMedia("(min-width: 1024px)").matches) setShowSessions(false);
    };

    const handleSelectSession = (targetSessionId: string) => {
        if (targetSessionId === sessionId && !historyError) return;
        setSessionActionError("");
        if (!window.matchMedia("(min-width: 1024px)").matches) setShowSessions(false);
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
        const confirmed = window.confirm("Hapus sesi percakapan ini?");
        if (!confirmed) return;

        setSessionActionError("");
        try {
            await deleteChatSession(targetSessionId);
            setSessions((prev) => prev.filter((s) => s.session_id !== targetSessionId));
            if (sessionId === targetSessionId) {
                handleNewChat();
            }
        } catch (err) {
            setSessionActionError(toApiError(err).message);
        }
    };

    const syncSessionEntry = useCallback(
        (targetSessionId: string, title: string, previewText: string) => {
            const nowIso = new Date().toISOString();
            setSessions((prev) => {
                const updatedSession: ChatSession = {
                    session_id: targetSessionId,
                    title: title || "Percakapan Baru",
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
        <div className="flex min-h-dvh min-w-0 bg-[#fafafa]">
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
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => setShowSessions(true)}
                                id="session-history-toggle"
                                aria-label="Buka riwayat chat"
                                aria-controls="session-history"
                                aria-expanded={showSessions}
                                title="Riwayat chat"
                                className="size-11 shrink-0 lg:hidden"
                            >
                                <Icon
                                    icon="lucide:panel-left-open"
                                    width={19}
                                    height={19}
                                    aria-hidden="true"
                                />
                            </Button>
                            <QuotaUsageBar quota={quota} />
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={handleNewChat}
                                aria-label="Chat baru"
                                title="Chat baru"
                                className="size-11 shrink-0 lg:hidden"
                            >
                                <Icon icon="lucide:plus" width={20} height={20} aria-hidden="true" />
                            </Button>
                        </div>
                    }
                />

                <div className="flex min-h-0 min-w-0 flex-1">
                    {/* Panel Riwayat Sesi */}
                    {showSessions && (
                        <>
                            <button
                                type="button"
                                aria-label="Tutup riwayat sesi"
                                onClick={() => setShowSessions(false)}
                                className="fixed inset-0 z-30 bg-black/40 lg:hidden"
                            />
                            <aside
                                id="session-history"
                                ref={sessionPanelRef}
                                aria-label="Riwayat sesi percakapan"
                                className="fixed inset-y-0 left-0 z-40 flex h-dvh w-[min(20rem,85vw)] min-h-0 flex-col border-r border-gray-200 bg-white pt-[calc(3.5rem+env(safe-area-inset-top))] shadow-xl lg:relative lg:inset-auto lg:z-auto lg:h-full lg:w-72 lg:shrink-0 lg:bg-gray-50/80 lg:pt-0 lg:shadow-none"
                            >
                                <div className="flex items-center justify-between gap-2 border-b border-gray-200 p-3">
                                    <Button
                                        type="button"
                                        onClick={handleNewChat}
                                        className="min-h-11 flex-1 justify-center"
                                    >
                                        <Icon icon="lucide:plus" width={16} height={16} />
                                        <span>Chat Baru</span>
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        onClick={() => setShowSessions(false)}
                                        data-session-close
                                        aria-label="Tutup panel riwayat"
                                        title="Sembunyikan riwayat"
                                        className="size-11 shrink-0 text-gray-500"
                                    >
                                        <Icon
                                            icon="lucide:panel-left-close"
                                            width={18}
                                            height={18}
                                        />
                                    </Button>
                                </div>

                                {sessionActionError && (
                                    <div
                                        role="alert"
                                        className="break-words bg-red-50 px-3 py-2 text-xs text-red-600 [overflow-wrap:anywhere]"
                                    >
                                        {sessionActionError}
                                    </div>
                                )}

                                <div className="flex-1 space-y-1 overflow-y-auto p-2">
                                    {sessionsLoading ? (
                                        <p className="px-3 py-4 text-xs text-gray-500">
                                            Memuat riwayat sesi...
                                        </p>
                                    ) : sessions.length === 0 ? (
                                        <p className="px-3 py-4 text-xs text-gray-500">
                                            Belum ada riwayat percakapan.
                                        </p>
                                    ) : (
                                        sessions.map((session) => {
                                            const isActive = session.session_id === sessionId;
                                            const isEditing =
                                                editingSessionId === session.session_id;

                                            return (
                                                <div
                                                    key={session.session_id}
                                                    className={`group flex min-w-0 items-center gap-1 rounded-lg px-2.5 py-2 text-sm transition-colors ${
                                                        isActive
                                                            ? "bg-blue-50 font-semibold text-blue-700"
                                                            : "text-gray-700 hover:bg-gray-200/60"
                                                    }`}
                                                >
                                                    {isEditing ? (
                                                        <input
                                                            type="text"
                                                            value={editingTitle}
                                                            autoFocus
                                                            maxLength={100}
                                                            aria-label="Ubah judul sesi"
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
                                                            className="w-full rounded border border-blue-400 bg-white px-2 py-1 text-sm text-gray-900 outline-none"
                                                        />
                                                    ) : (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    handleSelectSession(
                                                                        session.session_id,
                                                                    )
                                                                }
                                                                className="min-w-0 flex-1 cursor-pointer text-left"
                                                            >
                                                                <p className="truncate">
                                                                    {session.title}
                                                                </p>
                                                                {session.last_message_preview && (
                                                                    <p className="truncate text-xs font-normal text-gray-400">
                                                                        {session.last_message_preview}
                                                                    </p>
                                                                )}
                                                            </button>

                                                            <div className="flex shrink-0 items-center gap-0.5 lg:opacity-0 lg:transition-opacity lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        startRename(session);
                                                                    }}
                                                                    aria-label={`Ubah judul: ${session.title}`}
                                                                    className="flex size-9 cursor-pointer items-center justify-center rounded-lg text-gray-500 hover:bg-gray-200 hover:text-gray-800"
                                                                >
                                                                    <Icon
                                                                        icon="lucide:pencil"
                                                                        width={14}
                                                                        height={14}
                                                                    />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        void handleDeleteSession(
                                                                            session.session_id,
                                                                        );
                                                                    }}
                                                                    aria-label={`Hapus sesi: ${session.title}`}
                                                                    className="flex size-9 cursor-pointer items-center justify-center rounded-lg text-gray-500 hover:bg-red-100 hover:text-red-600"
                                                                >
                                                                    <Icon
                                                                        icon="lucide:trash-2"
                                                                        width={14}
                                                                        height={14}
                                                                    />
                                                                </button>
                                                            </div>
                                                        </>
                                                    )}
                                                </div>
                                            );
                                        })
                                    )}
                                </div>
                            </aside>
                        </>
                    )}

                    {/* Area Chat Utama */}
                    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
                        {initializing ? (
                            <LoadingState label="Memuat riwayat percakapan..." />
                        ) : historyError ? (
                            <ErrorState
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
                                        <div className="flex size-12 items-center justify-center rounded-2xl border border-blue-200 bg-blue-50 shadow-xs">
                                            <img
                                                src="/logo.png"
                                                alt=""
                                                className="size-7 object-contain"
                                            />
                                        </div>
                                        <h1 className="text-xl font-bold text-gray-900 sm:text-3xl">
                                            Halo, mau bahas apa hari ini?
                                        </h1>
                                        <p className="max-w-lg text-sm text-gray-500">
                                            Tanyakan laporan penjualan, produk terlaris, jam tersibuk, atau insight kafe Anda berdasarkan data transaksi aktual.
                                        </p>
                                    </div>

                                    <div
                                        className="grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2"
                                        role="group"
                                        aria-label="Contoh pertanyaan"
                                    >
                                        {EXAMPLE_PROMPTS.map((item) => (
                                            <button
                                                key={item.label}
                                                type="button"
                                                onClick={() => submitPrompt(item.label)}
                                                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 text-left text-sm font-medium text-gray-700 shadow-2xs transition-colors hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-700"
                                            >
                                                <Icon
                                                    icon={item.icon}
                                                    width={17}
                                                    height={17}
                                                    className="shrink-0 text-blue-600"
                                                    aria-hidden="true"
                                                />
                                                <span className="truncate">{item.label}</span>
                                            </button>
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
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={() => scrollToBottom("smooth")}
                                            aria-label="Gulir ke bawah"
                                            className="pointer-events-auto rounded-full border-gray-300 bg-white/95 px-3.5 shadow-md backdrop-blur-xs hover:bg-gray-50"
                                        >
                                            <Icon icon="lucide:arrow-down" width={14} height={14} />
                                            <span>Ke bawah</span>
                                        </Button>
                                    </div>
                                )}

                                <div className="flex justify-center border-t border-gray-200/70 bg-[#fafafa]/95 px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-xs sm:px-6 sm:pb-5">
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
            </div>
        </div>
    );
};

export default IrisAI;
