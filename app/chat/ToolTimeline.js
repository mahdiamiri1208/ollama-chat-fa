import { formatShortDuration } from "./helpers";

export function ToolTimeline({ tools }) {
  if (!tools || tools.length === 0) return null;

  const label = { running: "در حال اجرا", done: "انجام شد", error: "خطا" };

  return (
    <div className="tools">
      {tools.map((t) => (
        <details className="tool" key={t.id} open={t.status === "error"}>
          <summary>
            <span className="tool-name">
              {t.name}({JSON.stringify(t.args ?? {})})
            </span>
            <span className={`tool-status ${t.status}`}>
              {label[t.status] || t.status}
              {t.ms ? ` · ${formatShortDuration(t.ms)}` : ""}
            </span>
          </summary>
          <div className="tool-payload">
            <pre>{t.result ?? "بدون خروجی"}</pre>
          </div>
        </details>
      ))}
    </div>
  );
}
