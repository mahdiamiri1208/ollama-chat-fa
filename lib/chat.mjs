import { getOllamaBaseUrl } from "./config.mjs";
import { semanticSearch } from "./semantic.mjs";
import { loadStoreData } from "./store.mjs";
import {
  STATIC_TOOLS,
  SYSTEM_PROMPT,
  TOOL_IMPLEMENTATIONS,
  buildListProductsTool,
} from "./tools.mjs";

/** @typedef {import("./types.mjs").SemanticMap} SemanticMap */
/** @typedef {import("./types.mjs").ToolCall} ToolCall */

export const DEFAULT_MODEL = "gpt-oss:20b";
const MAX_TOOL_ITERATIONS = 6;
// اگر embed نقشه‌ی سؤال تا این مدت آماده نشود، استریم را بیشتر نگه نمی‌داریم.
const QUESTION_MAP_TIMEOUT_MS = 2000;

// سرور شرکت گاهی پشتِ یک gateway با timeout کوتاه است و ۵۰۲ گذرا می‌دهد؛
// پس روی خطاهای گذرای درگاه چند بار دوباره تلاش می‌کنیم.
const RETRY_STATUSES = new Set([502, 503, 504]);
const MAX_ATTEMPTS = 3;

/**
 * @param {any[]} messages
 * @param {string} model
 * @param {any[]} tools
 * @param {AbortSignal} signal
 * @param {boolean} think
 * @returns {Promise<Response>}
 */
async function openOllamaStream(messages, model, tools, signal, think) {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const res = await fetch(`${getOllamaBaseUrl()}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages,
        tools,
        think,
        stream: true,
        keep_alive: "30m",
      }),
      signal,
    });

    if (res.ok) return res;

    const text = await res.text().catch(() => "");
    if (RETRY_STATUSES.has(res.status) && attempt < MAX_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, 700 * attempt));
      continue;
    }
    throw new Error(`Ollama با کد ${res.status} پاسخ داد. ${text}`);
  }
}

/**
 * خطوط NDJSON پاسخ Ollama را یکی‌یکی برمی‌گرداند.
 * @param {Response} res
 * @returns {AsyncGenerator<any>}
 */
async function* ollamaChunks(res) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        try {
          yield JSON.parse(line);
        } catch {
          // یک خط خراب کل استریم را قطع نکند.
        }
      }
    }
    buffer += decoder.decode();
    const tail = buffer.trim();
    if (tail) {
      try {
        yield JSON.parse(tail);
      } catch {
        // ignore
      }
    }
  } finally {
    reader.releaseLock();
  }
}

// یک دور کامل گفتگو با مدل (شامل حلقه‌ی tool-calling) را اجرا می‌کند و
// رویدادهای NDJSON را از طریق emit به رابط کاربری می‌فرستد.
/**
 * @param {import("./types.mjs").StreamAssistantOptions} options
 * @returns {Promise<void>}
 */
export async function streamAssistant({
  emit,
  messages,
  model,
  think,
  signal,
  lastUserText,
  user,
}) {
  const tools = [...STATIC_TOOLS, buildListProductsTool(loadStoreData())];
  /** @type {any[]} */
  const conversation = [{ role: "system", content: SYSTEM_PROMPT }, ...messages];
  /** @type {{ name: string, args: Record<string, any>, result: string }[]} */
  const toolLog = [];
  const stats = { tokens: 0, evalNs: 0, totalNs: 0 };
  let anyContent = false;
  let semanticMapSent = false;
  /** @type {Promise<SemanticMap | null> | null} */
  let questionMapPromise = null;

  const emitStats = () => {
    if (stats.tokens <= 0) return;
    emit({
      type: "stats",
      tokens: stats.tokens,
      durationMs: Math.round(stats.totalNs / 1e6),
      tokensPerSecond:
        stats.evalNs > 0
          ? Number((stats.tokens / (stats.evalNs / 1e9)).toFixed(2))
          : 0,
    });
  };

  // embed نقشه‌ی سؤال فقط وقتی شروع می‌شود که معلوم باشد مسیر به نقشه‌ی ابزار
  // معنایی نمی‌رسد؛ تا وقتی ابزار معنایی صدا زده می‌شود embed اضافه نرود.
  const startQuestionMap = () => {
    if (questionMapPromise || semanticMapSent || !lastUserText) return;
    questionMapPromise = semanticSearch(lastUserText, { signal })
      .then(({ map }) => map || null)
      .catch(() => null);
  };

  const finishWithMap = async () => {
    if (!semanticMapSent && questionMapPromise) {
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let timer;
      /** @type {Promise<SemanticMap | null>} */
      const timeout = new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), QUESTION_MAP_TIMEOUT_MS);
      });
      const map = await Promise.race([questionMapPromise, timeout]);
      clearTimeout(timer);
      if (map && !signal.aborted) emit({ type: "map", map });
    }
    emitStats();
  };

  for (let turn = 0; turn < MAX_TOOL_ITERATIONS; turn++) {
    const res = await openOllamaStream(conversation, model, tools, signal, think);

    let content = "";
    let thinking = "";
    /** @type {ToolCall[]} */
    const toolCalls = [];
    const seenCalls = new Set();

    for await (const chunk of ollamaChunks(res)) {
      const msg = chunk.message || {};

      if (msg.thinking) {
        thinking += msg.thinking;
        emit({ type: "thinking", delta: msg.thinking });
      }
      if (msg.content) {
        content += msg.content;
        anyContent = true;
        startQuestionMap();
        emit({ type: "content", delta: msg.content });
      }
      if (Array.isArray(msg.tool_calls)) {
        for (const call of msg.tool_calls) {
          // بعضی نسخه‌های Ollama tool_calls را در چند چانک تکرار می‌کنند.
          const key = JSON.stringify(call);
          if (!seenCalls.has(key)) {
            seenCalls.add(key);
            toolCalls.push(call);
          }
        }
      }
      if (chunk.done) {
        if (typeof chunk.eval_count === "number") stats.tokens += chunk.eval_count;
        if (typeof chunk.eval_duration === "number") stats.evalNs += chunk.eval_duration;
        if (typeof chunk.total_duration === "number") stats.totalNs += chunk.total_duration;
      }
    }

    if (toolCalls.length === 0) {
      if (!anyContent) {
        startQuestionMap();
        const fallback = toolLog.length
          ? `بر اساس داده‌های فروشگاه:\n${toolLog.at(-1).result}`
          : "مدل پاسخ متنی تولید نکرد؛ لطفاً دوباره تلاش کنید.";
        emit({ type: "content", delta: fallback });
      }
      await finishWithMap();
      return;
    }

    const normalizedCalls = toolCalls.map((call, idx) => ({
      ...call,
      id: call.id || `call_${turn}_${idx}`,
    }));

    conversation.push({
      role: "assistant",
      content,
      ...(thinking ? { thinking } : {}),
      tool_calls: normalizedCalls,
    });

    for (const toolCall of normalizedCalls) {
      const id = toolCall.id;
      const fnName = toolCall.function?.name || "unknown";
      const rawArgs = toolCall.function?.arguments;

      /** @type {Record<string, any>} */
      let fnArgs = {};
      let argsValid = true;
      try {
        fnArgs = typeof rawArgs === "string" ? JSON.parse(rawArgs) : rawArgs || {};
      } catch {
        argsValid = false;
      }

      emit({ type: "tool", id, name: fnName, args: argsValid ? fnArgs : rawArgs, status: "running" });
      const startedAt = Date.now();

      /** @type {string} */
      let resultText = "";
      /** @type {SemanticMap | undefined} */
      let map;
      /** @type {import("./types.mjs").OrderForm | undefined} */
      let form;
      /** @type {"running" | "done" | "error"} */
      let status = "done";
      const fn = argsValid ? TOOL_IMPLEMENTATIONS[fnName] : null;

      if (!argsValid) {
        status = "error";
        resultText = "خطا: آرگومان‌های ابزار JSON معتبر نبود.";
      } else if (!fn) {
        status = "error";
        resultText = `تابعی به اسم ${fnName} پیدا نشد.`;
      } else {
        try {
          const raw = await fn(fnArgs, { signal, lastUserText, user: user ?? null });
          // ابزارها علاوه بر متن می‌توانند داده‌ی ساختاری (نقشه یا فرم) برگردانند.
          const structured = raw && typeof raw === "object";
          resultText = structured ? raw.text : String(raw);
          if (structured && raw.map) map = raw.map;
          if (structured && raw.form) form = raw.form;
        } catch (err) {
          if (err?.name === "AbortError") throw err;
          status = "error";
          resultText = `خطا در اجرای ابزار: ${err?.message || "خطای ناشناخته"}`;
        }
      }

      const ms = Date.now() - startedAt;
      toolLog.push({ name: fnName, args: fnArgs, result: resultText });
      if (map) semanticMapSent = true;

      emit({
        type: "tool",
        id,
        name: fnName,
        args: argsValid ? fnArgs : rawArgs,
        status,
        result: resultText,
        ms,
        ...(map ? { map } : {}),
        ...(form ? { form } : {}),
      });

      conversation.push({
        role: "tool",
        content: resultText,
        tool_call_id: id,
      });
    }

    // اگر ابزار معنایی صدا زده نشد، embed سؤال را موازی با دور بعدی مدل شروع کن.
    startQuestionMap();
  }

  if (!anyContent) {
    startQuestionMap();
    emit({
      type: "content",
      delta: toolLog.length
        ? `بر اساس داده‌های فروشگاه:\n${toolLog.at(-1).result}`
        : "تعداد دفعات فراخوانی ابزار بیش از حد مجاز شد.",
    });
  }
  await finishWithMap();
}
