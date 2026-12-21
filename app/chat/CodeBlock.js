import { useState } from "react";

export function CodeBlock({ language, code }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard permission denied.
    }
  }

  return (
    <div className="code-block">
      <div className="code-head">
        <span>{language}</span>
        <span className="spacer" />
        <button className="mini-btn" onClick={copy} type="button">
          {copied ? "کپی شد" : "کپی"}
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}

export const markdownComponents = {
  table: (props) => (
    <div className="table-wrap">
      <table {...props} />
    </div>
  ),
  // Never auto-load remote images: the URL itself could leak data. Show the alt text only.
  img: ({ alt }) => (alt ? <span>{alt}</span> : null),
  pre: ({ children }) => <>{children}</>,
  code({ className, children, ...props }) {
    const text = String(children ?? "");
    const match = /language-([\w-]+)/.exec(className || "");
    const isBlock = Boolean(match) || text.includes("\n");
    if (!isBlock) {
      return (
        <code className={className} {...props}>
          {children}
        </code>
      );
    }
    return (
      <CodeBlock
        language={match ? match[1] : "متن"}
        code={text.replace(/\n$/, "")}
      />
    );
  },
};
