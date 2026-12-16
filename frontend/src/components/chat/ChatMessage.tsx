import type { ChatMessageData } from "../../services/chat";

const ChatMessage = ({ role, content }: ChatMessageData) => {
    return (
        <div className={`flex ${role === "user" ? "justify-end" : "justify-start"}`}>
            <p
                className={
                    role === "user"
                        ? "max-w-[90%] break-words rounded-lg bg-blue-600 px-4 py-2 text-white whitespace-pre-wrap leading-relaxed [overflow-wrap:anywhere] sm:max-w-[80%]"
                        : "max-w-[90%] break-words whitespace-pre-wrap leading-relaxed text-gray-900 [overflow-wrap:anywhere] sm:max-w-[80%]"
                }
            >
                {content}
            </p>
        </div>
    );
};

export default ChatMessage;
