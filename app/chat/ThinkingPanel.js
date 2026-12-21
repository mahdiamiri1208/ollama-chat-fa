import { useState } from "react";
import { Icon } from "./Icon";
import { formatSeconds } from "./helpers";

export function ThinkingPanel({ text, live, startedAt, elapsedMs }) {
  // Opens automatically while reasoning streams, collapses once the answer starts.
  const [manual, setManual] = useState(null);
  const open = manual === null ? live : manual;

  // While live, the parent re-renders every 200 ms, so the timer keeps moving
  // even when the model pauses between chunks.
  const shownMs = live && startedAt ? Date.now() - startedAt : elapsedMs;

  return (
    <div className={`thinking ${live ? "live" : ""} ${open ? "open" : ""}`}>
      {live && <span className="thinking-pulse" />}
      <button
        className="thinking-head"
        onClick={() => setManual(!open)}
        type="button"
      >
        <Icon.Brain style={{ width: 14, height: 14 }} />
        <span>{live ? "در حال فکر کردن" : "زنجیره‌ی فکر مدل"}</span>
        <span className="thinking-timer">{formatSeconds(shownMs)}</span>
        <Icon.Chevron className="chev" />
      </button>
      {open && (
        <div className="thinking-body">
          <div className="thinking-text">{text || "…"}</div>
        </div>
      )}
    </div>
  );
}
