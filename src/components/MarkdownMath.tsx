import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

interface MarkdownMathProps {
  content: string;
  className?: string;
}

export function MarkdownMath({ content, className = '' }: MarkdownMathProps) {
  return (
    <div
      className={`study-prose text-[15px] leading-relaxed text-slate-800 dark:text-slate-200 break-words ${className}`}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          code({ className: codeClassName, children, ...props }) {
            const isBlock = Boolean(codeClassName && codeClassName.includes('language-'));
            if (isBlock) {
              return (
                <code
                  className={`block bg-slate-900 text-slate-100 dark:bg-slate-950/90 border border-slate-800 rounded-lg p-3 overflow-x-auto text-xs font-mono ${codeClassName || ''}`}
                  {...props}
                >
                  {children}
                </code>
              );
            }
            return (
              <code
                className="bg-slate-200/70 dark:bg-slate-800 text-slate-900 dark:text-sky-200 font-mono text-[0.85em] px-1.5 py-0.5 rounded"
                {...props}
              >
                {children}
              </code>
            );
          },
          pre({ children }) {
            return <pre className="my-3 overflow-x-auto">{children}</pre>;
          },
          a({ href, children }) {
            const safeHref =
              href && (href.startsWith('http://') || href.startsWith('https://')) ? href : undefined;
            return (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sky-600 dark:text-sky-400 underline underline-offset-2 hover:text-sky-500"
              >
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
