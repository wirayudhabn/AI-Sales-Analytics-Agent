import { api, clearAuth, getToken } from "./api";

export type ChatRole = "user" | "assistant";

export type SalesReportProductRow = {
    rank: number;
    product_id: string;
    product_code: string | null;
    product_name: string;
    category: string;
    total_qty: number;
    total_revenue: number;
    revenue_share_percentage: number;
};

export type SalesReportComparison = {
    label: string;
    start_date: string;
    end_date: string;
    previous_omzet: number;
    previous_qty: number;
    previous_transactions: number;
    omzet_percentage: number;
    qty_percentage: number;
    transactions_percentage: number;
};

export type SalesReportPayload = {
    type: "sales_report";
    title: string;
    period: {
        start_date: string;
        end_date: string;
        label: string;
    };
    fetched_at: string;
    fetched_at_label: string;
    is_empty: boolean;
    kpi: {
        total_omzet: number;
        total_qty: number;
        total_transactions: number;
        top_product: {
            product_name: string;
            category: string;
            total_qty: number;
            total_revenue: number;
        } | null;
    };
    comparison: SalesReportComparison | null;
    top_products: SalesReportProductRow[];
    table_rows: SalesReportProductRow[];
    table_summary: {
        scope_label: string;
        listed_count: number;
        total_distinct_products: number;
        listed_qty_sum: number;
        listed_revenue_sum: number;
        period_total_omzet: number;
        period_total_qty: number;
    };
    follow_up_prompts: string[];
};

export type ChatMessageData = {
    id: string;
    role: ChatRole;
    content: string;
    report?: SalesReportPayload | null;
    error?: string | null;
    isStreaming?: boolean;
};

export type ChatResponse = {
    reply: string;
    session_id: string;
    title: string;
    report?: SalesReportPayload | null;
    function_call_executed: unknown;
};

export type AgentHistoryMessage = {
    _id: string;
    sender: "user" | "agent";
    text: string;
    report?: SalesReportPayload | null;
    function_call: unknown;
    timestamp: string;
};

export type AgentHistoryResponse = {
    session_id: string;
    title: string;
    messages: AgentHistoryMessage[];
};

export type ChatSession = {
    session_id: string;
    title: string;
    last_message_preview: string;
    updated_at: string;
};

export type ChatSessionsResponse = {
    sessions: ChatSession[];
};

export type RenameSessionResponse = {
    session_id: string;
    title: string;
};

export type AiQuotaStatus = {
    timezone: string;
    active_requests: number;
    window: {
        used_tokens: number;
        limit_tokens: number;
        percentage: number;
        hours: number;
        started_at: string | null;
        reset_at: string | null;
        reset_label: string;
        is_exhausted: boolean;
    };
    daily: {
        used_tokens: number;
        limit_tokens: number;
        percentage: number;
        reset_at: string;
        reset_label: string;
        is_exhausted: boolean;
    };
    monthly: {
        used_cost_idr: number;
        limit_cost_idr: number;
        percentage: number;
        reset_at: string;
        reset_label: string;
        is_exhausted: boolean;
    };
    limits: {
        max_input_chars: number;
        max_output_tokens: number;
        max_messages_per_minute: number;
    };
    warning_80: boolean;
    blocked_100: boolean;
};

export class ChatRateLimitError extends Error {
    status = 429;
    limitType?: string;
    resetAt?: string | null;
    retryAfterSeconds?: number | null;
    quota?: AiQuotaStatus | null;

    constructor(
        message: string,
        details?: {
            limitType?: string;
            resetAt?: string | null;
            retryAfterSeconds?: number | null;
            quota?: AiQuotaStatus | null;
        },
    ) {
        super(message);
        this.name = "ChatRateLimitError";
        this.limitType = details?.limitType;
        this.resetAt = details?.resetAt;
        this.retryAfterSeconds = details?.retryAfterSeconds;
        this.quota = details?.quota;
    }
}

export type StreamChatCallbacks = {
    onStatus?: (message: string) => void;
    onReport?: (report: SalesReportPayload) => void;
    onDelta?: (chunk: string) => void;
    onQuota?: (quota: AiQuotaStatus) => void;
    onDone?: (payload: {
        session_id: string;
        title: string;
        reply: string;
        report: SalesReportPayload | null;
        quota?: AiQuotaStatus | null;
    }) => void;
};

const CHAT_TIMEOUT = 120000;

export async function sendChat(message: string, sessionId?: string | null): Promise<ChatResponse> {
    const body: { message: string; session_id?: string } = { message };
    if (sessionId) {
        body.session_id = sessionId;
    }

    const { data } = await api.post<ChatResponse>("/v1/agent/chat", body, { timeout: CHAT_TIMEOUT });
    return data;
}

export async function streamChat(
    message: string,
    sessionId: string | null | undefined,
    callbacks: StreamChatCallbacks,
    signal?: AbortSignal,
): Promise<void> {
    const baseUrl = (import.meta.env.VITE_API_URL as string | undefined) ?? "";
    const url = `${baseUrl.replace(/\/$/, "")}/v1/agent/chat/stream`;
    const token = getToken();

    const body: { message: string; session_id?: string } = { message };
    if (sessionId) {
        body.session_id = sessionId;
    }

    const response = await fetch(url, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
        signal,
    });

    if (response.status === 401) {
        clearAuth();
        if (window.location.pathname !== "/login") {
            window.location.assign("/login");
        }
        throw new Error("Sesi login telah berakhir. Silakan login kembali.");
    }

    if (!response.ok) {
        let errorMessage = `Permintaan gagal (${response.status})`;
        let parsedBody: Record<string, unknown> | null = null;
        try {
            parsedBody = (await response.json()) as Record<string, unknown>;
            if (typeof parsedBody?.message === "string" && parsedBody.message) {
                errorMessage = parsedBody.message;
            }
        } catch {
            // abaikan gagal parse JSON
        }

        if (response.status === 429) {
            throw new ChatRateLimitError(errorMessage, {
                limitType: typeof parsedBody?.limit_type === "string" ? parsedBody.limit_type : undefined,
                resetAt: typeof parsedBody?.reset_at === "string" ? parsedBody.reset_at : null,
                retryAfterSeconds:
                    typeof parsedBody?.retry_after_seconds === "number"
                        ? parsedBody.retry_after_seconds
                        : null,
                quota:
                    parsedBody?.quota && typeof parsedBody.quota === "object"
                        ? (parsedBody.quota as AiQuotaStatus)
                        : null,
            });
        }

        throw new Error(errorMessage);
    }

    if (!response.body) {
        throw new Error("Browser tidak mendukung streaming respons.");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";
    let receivedDone = false;

    const processEventBlock = (block: string) => {
        const lines = block.split(/\r?\n/);
        let eventName = "message";
        const dataLines: string[] = [];

        for (const line of lines) {
            if (line.startsWith("event:")) {
                eventName = line.slice(6).trim();
            } else if (line.startsWith("data:")) {
                dataLines.push(line.slice(5).trim());
            }
        }

        if (dataLines.length === 0) return;

        const rawData = dataLines.join("\n");
        let parsed: Record<string, unknown>;
        try {
            parsed = JSON.parse(rawData) as Record<string, unknown>;
        } catch {
            return;
        }

        if (eventName === "status" && typeof parsed.message === "string") {
            callbacks.onStatus?.(parsed.message);
        } else if (eventName === "report" && parsed.report && typeof parsed.report === "object") {
            callbacks.onReport?.(parsed.report as SalesReportPayload);
        } else if (eventName === "delta" && typeof parsed.text === "string") {
            callbacks.onDelta?.(parsed.text);
        } else if (eventName === "done") {
            receivedDone = true;
            callbacks.onDone?.({
                session_id: String(parsed.session_id ?? ""),
                title: String(parsed.title ?? "Percakapan Baru"),
                reply: String(parsed.reply ?? ""),
                report: (parsed.report as SalesReportPayload | null | undefined) ?? null,
                quota: (parsed.quota as AiQuotaStatus | null | undefined) ?? null,
            });
        } else if (eventName === "error") {
            if (parsed.quota && typeof parsed.quota === "object") {
                callbacks.onQuota?.(parsed.quota as AiQuotaStatus);
            }
            const msg = typeof parsed.message === "string" ? parsed.message : "Terjadi kesalahan pada server.";
            throw new Error(msg);
        }
    };

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split(/\r?\n\r?\n/);
        buffer = blocks.pop() ?? "";

        for (const block of blocks) {
            if (block.trim() !== "") {
                processEventBlock(block);
            }
        }
    }

    if (buffer.trim() !== "") {
        processEventBlock(buffer);
    }

    if (!receivedDone && !signal?.aborted) {
        throw new Error("Koneksi streaming terputus sebelum selesai.");
    }
}

export async function getAgentQuota(): Promise<AiQuotaStatus> {
    const { data } = await api.get<{ quota: AiQuotaStatus }>("/v1/agent/quota");
    return data.quota;
}

export async function getChatHistory(sessionId: string): Promise<AgentHistoryResponse> {
    const { data } = await api.get<AgentHistoryResponse>("/v1/agent/history", {
        params: { session_id: sessionId },
    });
    return data;
}

export async function getChatSessions(): Promise<ChatSession[]> {
    const { data } = await api.get<ChatSessionsResponse>("/v1/agent/sessions");
    return data.sessions;
}

export async function renameChatSession(
    sessionId: string,
    title: string,
): Promise<RenameSessionResponse> {
    const { data } = await api.patch<RenameSessionResponse>(`/v1/agent/sessions/${sessionId}`, {
        title,
    });
    return data;
}

export async function deleteChatSession(sessionId: string): Promise<void> {
    await api.delete(`/v1/agent/sessions/${sessionId}`);
}
