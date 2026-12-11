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
    const [messages, setMessages] = useState<ChatMessageData[]>([]);
    const [input, setInput] = useState("");
    const [loading, setLoading] = useState(false);
    const [initializing, setInitializing] = useState(false);
    const [historyError, setHistoryError] = useState("");
    const [sessionId, setSessionId] = useState<string | null>(() => localStorage.getItem(sessionKey));

    // Multi-session state
    const [sessions, setSessions] = useState<ChatSession[]>([]);
    const [sessionsLoading, setSessionsLoading] = useState(true);
    const [showSessions, setShowSessions] = useState(true);
    const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
    const [editingTitle, setEditingTitle] = useState("");
    const [sessionActionError, setSessionActionError] = useState("");

    const bottomRef = useRef<HTMLDivElement>(null);

    const handleClick = () => {
        setHide(!hide);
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
    };

    const handleSelectSession = (targetSessionId: string) => {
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
        <div className="flex min-w-0">
            {/* Sidebar */}
            <Sidebar hide={hide} page={4} />

            <div className="flex-1 min-w-0 h-dvh flex flex-col">
                {/* Header */}
                <Header hide={hide} handleClick={handleClick} />

                <div className="flex-1 min-h-0 flex min-w-0">
                    {/* Panel Riwayat Sesi */}
                    {showSessions && (
                        <aside className="w-72 shrink-0 border-r border-gray-200 bg-gray-50/70 flex flex-col min-h-0">
                            <div className="p-3 border-b border-gray-200 flex items-center justify-between gap-2">
                                <button
                                    type="button"
                                    onClick={handleNewChat}
                                    className="cursor-pointer flex-1 flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
                                >
                                    <Icon icon="lucide:plus" width={16} height={16} />
                                    Chat Baru
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setShowSessions(false)}
                                    title="Tutup panel riwayat"
                                    className="cursor-pointer rounded-lg p-2 text-gray-500 hover:bg-gray-200/70 lg:hidden"
                                >
                                    <Icon icon="lucide:panel-left-close" width={18} height={18} />
                                </button>
                            </div>

                            {sessionActionError && (
                                <div className="px-3 py-2 text-xs text-red-600 bg-red-50 border-b border-red-100">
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
                                                className={`group flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm transition-colors ${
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
                                                            <p className="truncate">{session.title}</p>
                                                            {session.last_message_preview && (
                                                                <p className="truncate text-xs text-gray-400 font-normal">
                                                                    {session.last_message_preview}
                                                                </p>
                                                            )}
                                                        </button>

                                                        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                                                            <button
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    startRename(session);
                                                                }}
                                                                title="Ubah judul"
                                                                className="cursor-pointer rounded p-1 text-gray-500 hover:bg-gray-200 hover:text-gray-800"
                                                            >
                                                                <Icon icon="lucide:pencil" width={14} height={14} />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    void handleDeleteSession(session.session_id);
                                                                }}
                                                                title="Hapus sesi"
                                                                className="cursor-pointer rounded p-1 text-gray-500 hover:bg-red-100 hover:text-red-600"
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
                    )}

                    {/* Area Chat Utama */}
                    <div className="flex-1 min-w-0 flex flex-col min-h-0">
                        {!showSessions && (
                            <div className="px-4 pt-3">
                                <button
                                    type="button"
                                    onClick={() => setShowSessions(true)}
                                    className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-100"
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
                            <main className="flex-1 min-h-0 flex flex-col items-center justify-center gap-8 px-7">
                                <h1 className="text-3xl font-semibold text-black text-center">
                                    Halo, mau bahas apa hari ini?
                                </h1>
                                <ChatInput value={input} onChange={setInput} onSubmit={handleSend} disabled={loading} />
                            </main>
                        ) : (
                            // Keadaan chat: pesan bisa digulir, input menempel di bawah
                            <main className="flex-1 min-h-0 min-w-0 flex flex-col">
                                <div className="flex-1 overflow-y-auto">
                                    <div className="mx-auto w-full min-w-0 max-w-4xl space-y-8 px-7 py-8">
                                        {messages.map((message, index) => (
                                            <ChatMessage key={index} role={message.role} content={message.content} />
                                        ))}
                                        {loading && <p className="animate-pulse text-gray-500">Iris sedang menjawab...</p>}
                                        <div ref={bottomRef} />
                                    </div>
                                </div>
                                <div className="flex justify-center px-7 pb-8 pt-2">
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
