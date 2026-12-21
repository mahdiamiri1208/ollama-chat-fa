import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import { Icon } from "./Icon";
import { ThinkingPanel } from "./ThinkingPanel";
import { ToolTimeline } from "./ToolTimeline";
import { markdownComponents } from "./CodeBlock";
import { useState } from "react";
import {
  BLOCKED_HTML,
  formatSeconds,
  formatShortDuration,
  toPersianNumber,
} from "./helpers";

export function Answer({ message, isStreaming, onRegenerate, canRegenerate }) {
  const [copied, setCopied] = useState(false);
  const hasBody = Boolean(message.content);
  const responseMs =
    message.responseMs ??
    (isStreaming && message.responseStartedAt
      ? Date.now() - message.responseStartedAt
      : null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard permission denied.
    }
  }

  if (message.isError) {
    return (
      <div className="answer">
        <div className="error-note">
          {message.content}
          {canRegenerate && (
            <button className="link-btn" onClick={onRegenerate} type="button">
              تلاش دوباره
            </button>
          )}
        </div>
        {responseMs !== null && (
          <div className="response-duration">
            زمان پاسخ: {formatShortDuration(responseMs)}
          </div>
        )}
      </div>
    );
  }

  const waiting = isStreaming && !hasBody && !message.thinking;

  return (
    <div className="answer">
      {(message.thinking || (isStreaming && message.thinkingLive)) && (
        <ThinkingPanel
          text={message.thinking}
          live={Boolean(isStreaming && message.thinkingLive)}
          startedAt={message.thinkingStart}
          elapsedMs={message.thinkingMs}
        />
      )}

      <ToolTimeline tools={message.tools} />

      {waiting ? (
        <span className="typing">
          <span />
          <span />
          <span />
        </span>
      ) : (
        hasBody && (
          <div className="markdown">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeRaw]}
              disallowedElements={BLOCKED_HTML}
              components={markdownComponents}
            >
              {message.content + (isStreaming ? " ▍" : "")}
            </ReactMarkdown>
          </div>
        )
      )}

      {isStreaming && responseMs !== null && (
        <div className="response-duration" aria-live="off">
          زمان پاسخ: {formatShortDuration(responseMs)}
        </div>
      )}

      {!isStreaming && hasBody && (
        <div className="answer-foot">
          {message.stats && (
            <div className="stats">
              {message.stats.tokens ? (
                <span>{toPersianNumber(message.stats.tokens)} توکن</span>
              ) : null}
              {message.stats.tps ? (
                <span>
                  {toPersianNumber(message.stats.tps.toFixed(1))} توکن بر ثانیه
                </span>
              ) : null}
              {message.stats.ms ? (
                <span>{formatSeconds(message.stats.ms)}</span>
              ) : null}
            </div>
          )}
          {message.stopped && <span className="stats">متوقف شد</span>}
          {responseMs !== null && (
            <span className="response-duration">
              زمان پاسخ: {formatShortDuration(responseMs)}
            </span>
          )}
          <span className="spacer" />
          <button className="mini-btn" onClick={copy} type="button">
            <Icon.Copy />
            {copied ? "کپی شد" : "کپی"}
          </button>
          {canRegenerate && (
            <button className="mini-btn" onClick={onRegenerate} type="button">
              <Icon.Refresh />
              دوباره بساز
            </button>
          )}
        </div>
      )}
    </div>
  );
}
