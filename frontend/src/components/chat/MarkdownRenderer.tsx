import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Components } from "react-markdown";

type MarkdownRendererProps = {
    content: string;
    className?: string;
};

const components: Components = {
    h1: ({ children }) => (
        <h1 className="mt-4 mb-2 text-lg font-bold tracking-tight text-gray-900 first:mt-0">{children}</h1>
    ),
    h2: ({ children }) => (
        <h2 className="mt-4 mb-2 text-base font-bold text-gray-900 first:mt-0">{children}</h2>
    ),
    h3: ({ children }) => (
        <h3 className="mt-3.5 mb-1.5 text-sm font-bold text-gray-900 first:mt-0">{children}</h3>
    ),
    h4: ({ children }) => (
        <h4 className="mt-3 mb-1 text-sm font-semibold text-gray-800 first:mt-0">{children}</h4>
    ),
    p: ({ children }) => (
        <p className="mb-3 leading-relaxed text-gray-800 last:mb-0 break-words [overflow-wrap:anywhere]">
            {children}
        </p>
    ),
    ul: ({ children }) => (
        <ul className="mb-3 list-disc space-y-1.5 pl-5 text-gray-800 last:mb-0">{children}</ul>
    ),
    ol: ({ children }) => (
        <ol className="mb-3 list-decimal space-y-1.5 pl-5 text-gray-800 last:mb-0">{children}</ol>
    ),
    li: ({ children }) => (
        <li className="leading-relaxed break-words [overflow-wrap:anywhere]">{children}</li>
    ),
    strong: ({ children }) => <strong className="font-bold text-gray-900">{children}</strong>,
    em: ({ children }) => <em className="italic text-gray-800">{children}</em>,
    blockquote: ({ children }) => (
        <blockquote className="my-3 border-l-3 border-blue-400 bg-blue-50/50 py-1.5 pl-3.5 pr-2 text-sm text-gray-700 rounded-r-md">
            {children}
        </blockquote>
    ),
    hr: () => <hr className="my-4 border-gray-200" />,
    a: ({ href, children }) => (
        <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-blue-600 underline decoration-blue-300 underline-offset-2 hover:text-blue-700"
        >
            {children}
        </a>
    ),
    code: ({ className, children }) => {
        const isBlock = Boolean(className?.includes("language-"));
        if (isBlock) {
            return (
                <code className="block overflow-x-auto rounded-lg bg-gray-900 p-3.5 font-mono text-xs leading-relaxed text-gray-100">
                    {children}
                </code>
            );
        }
        return (
            <code className="rounded bg-gray-100 px-1.5 py-0.5 font-mono text-[0.85em] text-gray-800">
                {children}
            </code>
        );
    },
    pre: ({ children }) => <pre className="my-3 overflow-x-auto rounded-lg">{children}</pre>,
    table: ({ children }) => (
        <div className="my-3 w-full overflow-x-auto overscroll-x-contain rounded-lg border border-gray-200 bg-white">
            <table className="w-full min-w-[420px] border-collapse text-sm">{children}</table>
        </div>
    ),
    thead: ({ children }) => <thead className="bg-gray-50 text-gray-700">{children}</thead>,
    tbody: ({ children }) => <tbody className="divide-y divide-gray-100">{children}</tbody>,
    tr: ({ children }) => <tr className="transition-colors hover:bg-gray-50/60">{children}</tr>,
    th: ({ children, style }) => (
        <th
            style={style}
            className="border-b border-gray-200 px-3 py-2 text-left text-xs font-semibold text-gray-700"
        >
            {children}
        </th>
    ),
    td: ({ children, style }) => (
        <td style={style} className="px-3 py-2 text-sm text-gray-800">
            {children}
        </td>
    ),
};

const MarkdownRenderer = ({ content, className }: MarkdownRendererProps) => {
    return (
        <div className={className}>
            <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={components}>
                {content}
            </ReactMarkdown>
        </div>
    );
};

export default MarkdownRenderer;
