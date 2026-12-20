import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Components } from "react-markdown";

type MarkdownRendererProps = {
    content: string;
    className?: string;
};

const components: Components = {
    h1: ({ children }) => (
        <h1 className="mt-4 mb-2 text-lg font-bold tracking-tight text-iris-foreground-strong first:mt-0">{children}</h1>
    ),
    h2: ({ children }) => (
        <h2 className="mt-4 mb-2 text-base font-bold text-iris-foreground-strong first:mt-0">{children}</h2>
    ),
    h3: ({ children }) => (
        <h3 className="mt-4 mb-2 text-sm font-bold text-iris-foreground-strong first:mt-0">{children}</h3>
    ),
    h4: ({ children }) => (
        <h4 className="mt-3 mb-1 text-sm font-semibold text-iris-foreground first:mt-0">{children}</h4>
    ),
    p: ({ children }) => (
        <p className="mb-4 text-[15px] leading-relaxed text-iris-foreground last:mb-0 break-words [overflow-wrap:anywhere]">
            {children}
        </p>
    ),
    ul: ({ children }) => (
        <ul className="mb-4 list-disc space-y-2 pl-5 text-[15px] text-iris-foreground last:mb-0">{children}</ul>
    ),
    ol: ({ children }) => (
        <ol className="mb-4 list-decimal space-y-2 pl-5 text-[15px] text-iris-foreground last:mb-0">{children}</ol>
    ),
    li: ({ children }) => (
        <li className="leading-relaxed break-words [overflow-wrap:anywhere]">{children}</li>
    ),
    strong: ({ children }) => <strong className="font-bold text-iris-foreground-strong">{children}</strong>,
    em: ({ children }) => <em className="italic text-iris-foreground">{children}</em>,
    blockquote: ({ children }) => (
        <blockquote className="my-4 rounded-r-lg border-l-4 border-iris-primary bg-iris-primary-subtle py-2 pl-4 pr-2 text-[15px] text-iris-foreground">
            {children}
        </blockquote>
    ),
    hr: () => <hr className="my-4 border-iris-border" />,
    a: ({ href, children }) => (
        <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-iris-primary underline decoration-iris-primary-border underline-offset-2 hover:text-iris-primary-hover"
        >
            {children}
        </a>
    ),
    code: ({ className, children }) => {
        const isBlock = Boolean(className?.includes("language-"));
        if (isBlock) {
            return (
                <code className="block overflow-x-auto rounded-lg bg-iris-foreground-strong p-4 font-mono text-xs leading-relaxed text-iris-surface">
                    {children}
                </code>
            );
        }
        return (
            <code className="rounded bg-iris-surface-hover px-2 py-1 font-mono text-[0.85em] text-iris-foreground">
                {children}
            </code>
        );
    },
    pre: ({ children }) => <pre className="my-3 overflow-x-auto rounded-lg">{children}</pre>,
    table: ({ children }) => (
        <div className="my-4 w-full overflow-x-auto overscroll-x-contain rounded-xl border border-iris-border bg-iris-surface">
            <table className="w-full min-w-[420px] border-collapse text-[15px]">{children}</table>
        </div>
    ),
    thead: ({ children }) => <thead className="bg-iris-surface-muted text-iris-foreground">{children}</thead>,
    tbody: ({ children }) => <tbody className="divide-y divide-iris-border">{children}</tbody>,
    tr: ({ children }) => <tr className="transition-colors hover:bg-iris-surface-muted">{children}</tr>,
    th: ({ children, style }) => (
        <th
            style={style}
            className="border-b border-iris-border px-3 py-3 text-left text-sm font-semibold text-iris-foreground"
        >
            {children}
        </th>
    ),
    td: ({ children, style }) => (
        <td style={style} className="px-3 py-3 text-[15px] text-iris-foreground">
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
