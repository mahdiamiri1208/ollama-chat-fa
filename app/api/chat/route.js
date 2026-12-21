import { DEFAULT_MODEL, streamAssistant } from "../../../lib/chat.mjs";

export const runtime = "nodejs";

export async function POST(req) {
  let messages;
  let model;
  let think;
  try {
    const body = await req.json();
    messages = Array.isArray(body.messages)
      ? body.messages
          .filter(
            (message) =>
              message &&
              (message.role === "user" || message.role === "assistant") &&
              typeof message.content === "string",
          )
          .slice(-60)
          .map(({ role, content }) => ({ role, content: content.slice(0, 20000) }))
      : [];
    model = body.model || DEFAULT_MODEL;
    think = body.think === true;
  } catch (e) {
    return new Response(JSON.stringify({ error: "درخواست نامعتبر است." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const lastUserText =
    [...messages].reverse().find((m) => m.role === "user")?.content || "";

  const upstreamAbort = new AbortController();
  const onReqAbort = () => upstreamAbort.abort();
  if (req.signal.aborted) upstreamAbort.abort();
  else req.signal.addEventListener("abort", onReqAbort, { once: true });

  const encoder = new TextEncoder();
  let closed = false;

  const stream = new ReadableStream({
    start(out) {
      const emit = (event) => {
        if (closed) return;
        try {
          out.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          closed = true;
        }
      };

      const finish = () => {
        if (closed) return;
        closed = true;
        try {
          out.close();
        } catch {
          // استریم قبلاً توسط کلاینت بسته شده است.
        }
      };

      streamAssistant({
        emit,
        messages,
        model,
        think,
        signal: upstreamAbort.signal,
        lastUserText,
      })
        .then(finish)
        .catch((err) => {
          if (err?.name !== "AbortError") {
            emit({ type: "error", message: err?.message || "خطای ناشناخته." });
          }
          finish();
        })
        .finally(() => {
          req.signal.removeEventListener("abort", onReqAbort);
        });
    },
    cancel() {
      closed = true;
      upstreamAbort.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
