import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { ErrorState, Header, LoadingState, Sidebar } from "../../components";
import ChatInput from "../../components/chat/ChatInput";
import ChatMessage from "../../components/chat/ChatMessage";
import {
    deleteChatSession,
    getChatHistory,
    getChatSessions,
    renameChatSession,
    sendChat,
} from "../../services/chat";
import type { ChatMessageData, ChatSession } from "../../services/chat";
import { useAuth } from "../../context/AuthContext";
import { toApiError } from "../../services/api";

const IrisAI = () => {
    const { user } = useAuth();
    const sessionKey = `iris_session_id_${user?._id ?? "guest"}`;

    const [hide, setHide] = useState(false);
    const [mobileNavOpen, setMobileNavOpen] = useState(false);
    const [messages, setMessages] = useState<ChatMessageData[]>([]);
    const [input, setInput] = useState("");
    const [loading, setLoading] = useState(false);
    const [initializing, setInitializing] = useState(false);
    const [historyError, setHistoryError] = useState("");
    const [sessionId, setSessionId] = useState<string | null>(() => localStorage.getItem(sessionKey));

    // Multi-session state
    const [sessions, setSessions] = useState<ChatSession[]>([]);
    const [sessionsLoading, setSessionsLoading] = useState(true);
    const [showSessions, setShowSessions] = useState(() =>
        window.matchMedia("(min-width: 1024px)").matches,
    );
    const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
    const [editingTitle, setEditingTitle] = useState("");
    const [sessionActionError, setSessionActionError] = useState("");

    const bottomRef = useRef<HTMLDivElement>(null);
    const sessionPanelRef = useRef<HTMLElement>(null);

    const handleClick = () => {
        if (window.matchMedia("(min-width: 768px)").matches) {
            setHide((current) => !current);
        } else {
            setMobileNavOpen((current) => !current);
        }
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

    useEffect(() => {
        void loadSessions();
    }, [loadSessions]);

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
        const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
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
            if (event.shiftKey && (document.activeElement === first || !panel?.contains(document.activeElement))) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && (document.activeElement === last || !panel?.contains(document.activeElement))) {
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

    const loadHistoryForSession = useCallback(
        async (targetSessionId: string) => {
            setSessionId(targetSessionId);
            localStorage.setItem(sessionKey, targetSessionId);
            setInitializing(true);
            setHistoryError("");

            try {
                const response = await getChatHistory(targetSessionId);
                setMessages(
                    response.messages
                        .filter((message) => message.text.trim() !== "")
                        .map((message) => ({
                            role: message.sender === "agent" ? "assistant" : "user",
                            content: message.text,
                        })),
                );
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
        [sessionKey],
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

    // Gulir otomatis ke pesan terbaru
    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages, loading]);

    const handleNewChat = () => {
        localStorage.removeItem(sessionKey);
        setSessionId(null);
        setMessages([]);
        setHistoryError("");
        setSessionActionError("");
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

        // Optimistic UI update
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
            // Rollback jika gagal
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

    const handleSend = async () => {
        const text = input.trim();
        if (!text || loading) return;

        setMessages((prev) => [...prev, { role: "user", content: text }]);
        setInput("");
        setLoading(true);

        try {
            const response = await sendChat(text, sessionId);
            setSessionId(response.session_id);
            localStorage.setItem(sessionKey, response.session_id);
            setMessages((prev) => [...prev, { role: "assistant", content: response.reply }]);

            // Sinkronisasi daftar sesi otomatis tanpa reload
            const nowIso = new Date().toISOString();
            setSessions((prev) => {
                const existingIndex = prev.findIndex((s) => s.session_id === response.session_id);
                const updatedSession: ChatSession = {
                    session_id: response.session_id,
                    title: response.title || "Percakapan Baru",
                    last_message_preview: response.reply.slice(0, 60),
                    updated_at: nowIso,
                };
                if (existingIndex === -1) {
                    return [updatedSession, ...prev];
                }
                const next = prev.filter((s) => s.session_id !== response.session_id);
                return [updatedSession, ...next];
            });
        } catch (err) {
            const apiError = toApiError(err);
            setMessages((prev) => [
                ...prev,
                {
                    role: "assistant",
                    content: apiError.message || "Maaf, jawaban gagal dimuat. Coba kirim ulang pesanmu.",
                },
            ]);
        } finally {
            setLoading(false);
        }
    };

    const isEmpty = messages.length === 0;

    return (
        <div className="flex min-h-dvh min-w-0">
            {/* Sidebar */}
            <Sidebar hide={hide} mobileOpen={mobileNavOpen} onMobileNavigate={() => setMobileNavOpen(false)} page={4} />

            <div className="flex-1 min-w-0 h-dvh flex flex-col">
                {/* Header */}
            <Header hide={hide} mobileOpen={mobileNavOpen} handleClick={handleClick} />

                <div className="flex-1 min-h-0 flex min-w-0">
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
                                className="fixed inset-y-0 left-0 z-40 flex h-dvh w-[min(20rem,85vw)] min-h-0 flex-col border-r border-gray-200 bg-gray-50 pt-[calc(3.5rem+env(safe-area-inset-top))] shadow-xl lg:relative lg:inset-auto lg:z-auto lg:h-full lg:w-72 lg:shrink-0 lg:bg-gray-50/70 lg:pt-0 lg:shadow-none"
                            >
                            <div className="p-3 border-b border-gray-200 flex items-center justify-between gap-2">
                                <button
                                    type="button"
                                    onClick={handleNewChat}
                                    className="flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700"
                                >
                                    <Icon icon="lucide:plus" width={16} height={16} />
                                    Chat Baru
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setShowSessions(false)}
                                    data-session-close
                                    aria-label="Tutup panel riwayat"
                                    className="flex size-11 cursor-pointer items-center justify-center rounded-lg text-gray-500 hover:bg-gray-200/70 lg:hidden"
                                >
                                    <Icon icon="lucide:panel-left-close" width={18} height={18} />
                                </button>
                            </div>

                            {sessionActionError && (
                                <div role="alert" className="break-words bg-red-50 px-3 py-2 text-xs text-red-600 [overflow-wrap:anywhere]">
                                    {sessionActionError}
                                </div>
                            )}

                            <div className="flex-1 overflow-y-auto p-2 space-y-1">
                                {sessionsLoading ? (
                                    <p className="px-3 py-4 text-xs text-gray-500">Memuat riwayat sesi...</p>
                                ) : sessions.length === 0 ? (
                                    <p className="px-3 py-4 text-xs text-gray-500">
                                        Belum ada riwayat percakapan.
                                    </p>
                                ) : (
                                    sessions.map((session) => {
                                        const isActive = session.session_id === sessionId;
                                        const isEditing = editingSessionId === session.session_id;

                                        return (
                                            <div
                                                key={session.session_id}
                                                className={`group flex min-w-0 items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm transition-colors ${
                                                    isActive
                                                        ? "bg-blue-50 text-blue-700 font-medium"
                                                        : "text-gray-700 hover:bg-gray-200/60"
                                                }`}
                                            >
                                                {isEditing ? (
                                                    <input
                                                        type="text"
                                                        value={editingTitle}
                                                        autoFocus
                                                        maxLength={100}
                                                        onChange={(e) => setEditingTitle(e.target.value)}
                                                        onBlur={() => void commitRename(session.session_id)}
                                                        onKeyDown={(e) => {
                                                            if (e.key === "Enter") {
                                                                e.preventDefault();
                                                                void commitRename(session.session_id);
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
                                                            onClick={() => handleSelectSession(session.session_id)}
                                                            className="cursor-pointer flex-1 min-w-0 text-left"
                                                        >
                                                            <p className="break-words [overflow-wrap:anywhere]">{session.title}</p>
                                                            {session.last_message_preview && (
                                                                <p className="break-words text-xs font-normal text-gray-400 [overflow-wrap:anywhere]">
                                                                    {session.last_message_preview}
                                                                </p>
                                                            )}
                                                        </button>

                                                        <div className="flex shrink-0 items-center gap-0.5">
                                                            <button
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    startRename(session);
                                                                }}
                                                                aria-label={`Ubah judul: ${session.title}`}
                                                                className="flex size-11 cursor-pointer items-center justify-center rounded-lg text-gray-500 hover:bg-gray-200 hover:text-gray-800"
                                                            >
                                                                <Icon icon="lucide:pencil" width={14} height={14} />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    void handleDeleteSession(session.session_id);
                                                                }}
                                                                aria-label={`Hapus sesi: ${session.title}`}
                                                                className="flex size-11 cursor-pointer items-center justify-center rounded-lg text-gray-500 hover:bg-red-100 hover:text-red-600"
                                                            >
                                                                <Icon icon="lucide:trash-2" width={14} height={14} />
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
                    <div className="flex-1 min-w-0 flex flex-col min-h-0">
                        {!showSessions && (
                            <div className="px-4 pt-3">
                                <button
                                    type="button"
                                    onClick={() => setShowSessions(true)}
                                    id="session-history-toggle"
                                    aria-controls="session-history"
                                    aria-expanded={showSessions}
                                    className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100"
                                >
                                    <Icon icon="lucide:panel-left-open" width={15} height={15} />
                                    Riwayat Sesi
                                </button>
                            </div>
                        )}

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
                            // Keadaan kosong: sapaan dan input di tengah
                            <main className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 overflow-y-auto px-4 py-6 sm:gap-8 sm:px-7">
                                <h1 className="text-center text-2xl font-semibold text-black sm:text-3xl">
                                    Halo, mau bahas apa hari ini?
                                </h1>
                                <ChatInput value={input} onChange={setInput} onSubmit={handleSend} disabled={loading} />
                            </main>
                        ) : (
                            // Keadaan chat: pesan bisa digulir, input menempel di bawah
                            <main className="flex-1 min-h-0 min-w-0 flex flex-col">
                                <div className="flex-1 overflow-y-auto">
                                    <div className="mx-auto w-full min-w-0 max-w-4xl space-y-6 px-4 py-5 sm:space-y-8 sm:px-7 sm:py-8">
                                        {messages.map((message, index) => (
                                            <ChatMessage key={index} role={message.role} content={message.content} />
                                        ))}
                                        {loading && <p className="animate-pulse text-gray-500">Iris sedang menjawab...</p>}
                                        <div ref={bottomRef} />
                                    </div>
                                </div>
                                <div className="flex justify-center px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2 sm:px-7 sm:pb-8">
                                    <ChatInput value={input} onChange={setInput} onSubmit={handleSend} disabled={loading} />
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
