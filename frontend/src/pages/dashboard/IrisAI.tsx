import { useEffect, useRef, useState } from "react";
import { ErrorState, Header, LoadingState, Sidebar } from "../../components";
import ChatInput from "../../components/chat/ChatInput";
import ChatMessage from "../../components/chat/ChatMessage";
import { getChatHistory, sendChat } from "../../services/chat";
import type { ChatMessageData } from "../../services/chat";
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
    const bottomRef = useRef<HTMLDivElement>(null);

    const handleClick = () => {
        setHide(!hide);
    };

    // Muat riwayat sesi terakhir bila ada.
    useEffect(() => {
        let active = true;
        const stored = localStorage.getItem(sessionKey);

        if (!stored) {
            setSessionId(null);
            setMessages([]);
            return () => {
                active = false;
            };
        }

        setSessionId(stored);
        setInitializing(true);
        setHistoryError("");

        getChatHistory(stored)
            .then((response) => {
                if (!active) return;
                setMessages(
                    response.messages
                        .filter((message) => message.text.trim() !== "")
                        .map((message) => ({
                            role: message.sender === "agent" ? "assistant" : "user",
                            content: message.text,
                        })),
                );
            })
            .catch((err) => {
                if (!active) return;
                const apiError = toApiError(err);
                if (apiError.status === 404) {
                    localStorage.removeItem(sessionKey);
                    setSessionId(null);
                    setMessages([]);
                } else {
                    setHistoryError(apiError.message);
                }
            })
            .finally(() => {
                if (active) setInitializing(false);
            });

        return () => {
            active = false;
        };
    }, [sessionKey]);

    // Gulir otomatis ke pesan terbaru
    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages, loading]);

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

                {initializing ? (
                    <LoadingState label="Memuat riwayat percakapan..." />
                ) : historyError ? (
                    <ErrorState
                        message={historyError}
                        onRetry={() => {
                            setHistoryError("");
                            window.location.reload();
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
    );
};

export default IrisAI;
