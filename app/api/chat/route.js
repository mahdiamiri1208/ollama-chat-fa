import { getSessionUser } from "../../../lib/auth.mjs";
import { DEFAULT_MODEL, streamAssistant } from "../../../lib/chat.mjs";
import { getMaxChatBodyBytes, isModelAllowed } from "../../../lib/config.mjs";
import {
  checkRateLimit,
  clientKey,
  isAuthorized,
  jsonResponse,
  readBodyWithLimit,
} from "../../../lib/http.mjs";
import { logger } from "../../../lib/logger.mjs";

export const runtime = "nodejs";

export async function POST(req) {
  if (!isAuthorized(req)) {
    return jsonResponse({ error: "دسترسی غیرمجاز است." }, 401, {
      "WWW-Authenticate": "Bearer",
    });
  }

  const client = clientKey(req);
  const limit = checkRateLimit(client);
  if (!limit.allowed) {
    logger.warn("chat_rate_limited", { client });
    return jsonResponse(
      { error: "تعداد درخواست‌ها بیش از حد مجاز است؛ کمی بعد دوباره تلاش کنید." },
      429,
      { "Retry-After": String(limit.retryAfterSeconds) },
    );
  }

  const bodyResult = await readBodyWithLimit(req, getMaxChatBodyBytes());
  if (!bodyResult.ok) {
    logger.warn("chat_body_too_large", { client });
    return jsonResponse({ error: "حجم درخواست بیش از حد مجاز است." }, 413);
  }

  let messages;
  let model;
  let think;
  try {
    const body = JSON.parse(bodyResult.text);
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
    return jsonResponse({ error: "درخواست نامعتبر است." }, 400);
  }

  if (!isModelAllowed(model)) {
    return jsonResponse({ error: "مدل انتخاب‌شده مجاز نیست." }, 400);
  }

  const lastUserText =
    [...messages].reverse().find((m) => m.role === "user")?.content || "";
  const user = getSessionUser(req);

  const upstreamAbort = new AbortController();
  const onReqAbort = () => upstreamAbort.abort();
  if (req.signal.aborted) upstreamAbort.abort();
  else req.signal.addEventListener("abort", onReqAbort, { once: true });

  const encoder = new TextEncoder();
  let closed = false;
  let logged = false;
  const startedAt = Date.now();
  const logEnd = (outcome) => {
    if (logged) return;
    logged = true;
    logger.info("chat_stream_end", {
      client,
      model,
      messages: messages.length,
      think,
      outcome,
      durationMs: Date.now() - startedAt,
    });
  };
  const logError = (error) => {
    if (logged) return;
    logged = true;
    logger.error("chat_stream_error", {
      client,
      model,
      messages: messages.length,
      think,
      durationMs: Date.now() - startedAt,
      error,
    });
  };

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
        user,
      })
        .then(() => {
          logEnd("done");
          finish();
        })
        .catch((err) => {
          if (err?.name === "AbortError") {
            logEnd("aborted");
          } else {
            logError(err?.message || "unknown");
            emit({ type: "error", message: err?.message || "خطای ناشناخته." });
          }
          finish();
        })
        .finally(() => {
          req.signal.removeEventListener("abort", onReqAbort);
        });
    },
    cancel() {
      logEnd("cancelled");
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
