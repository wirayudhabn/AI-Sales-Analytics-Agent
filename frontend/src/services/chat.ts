import { api } from "./api";

export type ChatRole = "user" | "assistant";

export type ChatMessageData = {
    role: ChatRole;
    content: string;
};

export type ChatResponse = {
    reply: string;
    session_id: string;
    function_call_executed: unknown;
};

export type AgentHistoryMessage = {
    _id: string;
    sender: "user" | "agent";
    text: string;
    function_call: unknown;
    timestamp: string;
};

export type AgentHistoryResponse = {
    session_id: string;
    messages: AgentHistoryMessage[];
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

export async function getChatHistory(sessionId: string): Promise<AgentHistoryResponse> {
    const { data } = await api.get<AgentHistoryResponse>("/v1/agent/history", {
        params: { session_id: sessionId },
    });
    return data;
}
