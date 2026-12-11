import { api } from "./api";

export type ChatRole = "user" | "assistant";

export type ChatMessageData = {
    role: ChatRole;
    content: string;
};

export type ChatResponse = {
    reply: string;
    session_id: string;
    title: string;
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
