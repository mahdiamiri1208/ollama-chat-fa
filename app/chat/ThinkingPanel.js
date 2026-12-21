import { useState } from "react";
import { Icon } from "./Icon";
import { formatSeconds } from "./helpers";

// هر خط جهت خودش را از اولین حرف قوی می‌گیرد تا متن انگلیسی چپ‌چین و فارسی راست‌چین باشد.
function ThinkingText({ text }) {
  const lines = (text || "…").split("\n");
  return (
    <div className="thinking-text">
      {lines.map((line, index) => (
        <div className="thinking-line" dir="auto" key={index}>
          {line || "\u00A0"}
        </div>
      ))}
    </div>
  );
}

export function ThinkingPanel({ text, live, startedAt, elapsedMs }) {
  // Collapsed by default; the user opens it with the header button.
  const [open, setOpen] = useState(false);

  // While live, the parent re-renders every 200 ms, so the timer keeps moving
  // even when the model pauses between chunks.
  const shownMs = live && startedAt ? Date.now() - startedAt : elapsedMs;

  return (
    <div className={`thinking ${live ? "live" : ""} ${open ? "open" : ""}`}>
      {live && <span className="thinking-pulse" />}
      <button
        className="thinking-head"
        onClick={() => setOpen((value) => !value)}
        type="button"
        aria-expanded={open}
      >
        <Icon.Brain style={{ width: 14, height: 14 }} />
        <span>{live ? "در حال فکر کردن" : "زنجیره‌ی فکر مدل"}</span>
        <span className="thinking-timer">{formatSeconds(shownMs)}</span>
        <span className="thinking-toggle">{open ? "بستن" : "نمایش"}</span>
        <Icon.Chevron className="chev" />
      </button>
      {open && (
        <div className="thinking-body">
          <ThinkingText text={text} />
        </div>
      )}
    </div>
  );
}
