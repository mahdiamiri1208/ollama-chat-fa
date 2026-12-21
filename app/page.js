"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import "./chat.css";
import { Icon } from "./chat/Icon";
import { Answer } from "./chat/Answer";
import { ModelPicker } from "./chat/ModelPicker";
import { MapView } from "./chat/MapView";
import {
  PREFERRED_DEFAULT,
  STARTERS,
  endThinking,
  formatOrderDetailsMessage,
  loadState,
  saveState,
  toApiMessages,
  toPersianNumber,
  uid,
  userStorageKey,
} from "./chat/helpers";

/* =========================================================== main component */

export default function Home() {
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);

  const [models, setModels] = useState([]);
  const [selectedModel, setSelectedModel] = useState("");
  const [modelsLoading, setModelsLoading] = useState(true);
  const [modelsError, setModelsError] = useState("");

  const [thinkEnabled, setThinkEnabled] = useState(true);
  const [theme, setTheme] = useState("system");
  const [systemDark, setSystemDark] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const [, forceTick] = useState(0); // drives the live thinking timer
  const [semanticMap, setSemanticMap] = useState(null);
  const [mapOpen, setMapOpen] = useState(false);

  const scrollRef = useRef(null);
  const textareaRef = useRef(null);
  const abortRef = useRef(null);

  /* --------------------------------------------------------------- auth */

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/me")
      .then(async (res) => {
        if (cancelled) return;
        if (!res.ok) {
          router.replace("/login");
          return;
        }
        const data = await res.json().catch(() => null);
        if (!cancelled && data?.user?.phone) setUser({ phone: data.user.phone });
        else router.replace("/login");
      })
      .catch(() => {
        if (!cancelled) router.replace("/login");
      })
      .finally(() => {
        if (!cancelled) setAuthLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [router]);

  /* ------------------------------------------------- restore saved session */

  useEffect(() => {
    if (!user) return;
    const saved = loadState(userStorageKey(user.phone));
    const base = loadState();
    if (saved) {
      if (Array.isArray(saved.messages)) {
        // A message that was mid-thinking when the page closed is not live anymore.
        setMessages(
          saved.messages.map((m) =>
            m.thinkingLive ? { ...m, thinkingLive: false } : m,
          ),
        );
        // Restore the most recent semantic map so the panel survives a reload.
        for (let i = saved.messages.length - 1; i >= 0; i--) {
          const msg = saved.messages[i];
          const withMap = (msg.tools || []).find((t) => t.map);
          if (withMap) {
            setSemanticMap(withMap.map);
            break;
          }
          if (msg.questionMap) {
            setSemanticMap(msg.questionMap);
            break;
          }
        }
      }
      if (typeof saved.think === "boolean") setThinkEnabled(saved.think);
    }
    if (base?.theme) setTheme(base.theme);
    setHydrated(true);
  }, [user]);

  // Persist only after the saved session has been restored. Saving earlier
  // overwrites it with defaults, and React StrictMode runs effects twice in dev,
  // so the second run would then restore those defaults.
  // Messages are not saved while streaming to avoid a write per token.
  useEffect(() => {
    if (hydrated && !loading && user) {
      saveState({ messages }, userStorageKey(user.phone));
    }
  }, [hydrated, loading, messages, user]);

  useEffect(() => {
    if (hydrated && user) saveState({ think: thinkEnabled }, userStorageKey(user.phone));
  }, [hydrated, thinkEnabled, user]);

  useEffect(() => {
    if (!hydrated) return;
    saveState({ theme });
    const root = document.documentElement;
    if (theme === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", theme);
  }, [hydrated, theme]);

  // Track the OS color scheme so "system" resolves to a real value. Without
  // this, the first click on the theme button can pick the theme that is
  // already showing and appear to do nothing.
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const isDark = theme === "dark" || (theme === "system" && systemDark);

  // روی صفحه‌ی عریض پنل نقشه از ابتدا باز باشد؛ روی موبایل بسته می‌ماند.
  useEffect(() => {
    setMapOpen(window.matchMedia("(min-width: 1180px)").matches);
  }, []);

  /* ------------------------------------------------------------ model list */

  const loadModels = useCallback(async () => {
    setModelsLoading(true);
    setModelsError("");
    try {
      const res = await fetch("/api/models");
      const data = await res.json();

      if (!res.ok || data.error) {
        setModelsError(data.error || "لیست مدل‌ها دریافت نشد.");
        setModels([]);
        return;
      }

      const list = data.models || [];
      setModels(list);
      setSelectedModel((prev) => {
        const saved = user ? loadState(userStorageKey(user.phone))?.model : null;
        if (prev && list.includes(prev)) return prev;
        if (saved && list.includes(saved)) return saved;
        if (list.includes(PREFERRED_DEFAULT)) return PREFERRED_DEFAULT;
        return list[0] || "";
      });
    } catch {
      setModelsError("اتصال به Ollama برقرار نشد.");
      setModels([]);
    } finally {
      setModelsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) loadModels();
  }, [loadModels, user]);

  useEffect(() => {
    if (selectedModel && user) {
      saveState({ model: selectedModel }, userStorageKey(user.phone));
    }
  }, [selectedModel, user]);

  /* --------------------------------------------------------- scroll anchor */

  const scrollToEnd = useCallback((behavior = "smooth") => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    setAtBottom(distance < 90);
  }

  // "instant", not "auto": the transcript has CSS scroll-behavior: smooth, which
  // "auto" would follow. A smooth animation chasing every streamed token lags
  // behind and makes handleScroll think the user scrolled away.
  useEffect(() => {
    if (atBottom) scrollToEnd("instant");
  }, [messages, atBottom, scrollToEnd]);

  /* ---------------------------------------------------- live thinking clock */

  useEffect(() => {
    if (!loading) return undefined;
    const id = setInterval(() => forceTick((n) => n + 1), 200);
    return () => clearInterval(id);
  }, [loading]);

  /* -------------------------------------------------------- streaming core */

  const patchLast = useCallback((updater) => {
    setMessages((prev) => {
      if (prev.length === 0) return prev;
      const copy = [...prev];
      const last = copy[copy.length - 1];
      copy[copy.length - 1] = { ...last, ...updater(last) };
      return copy;
    });
  }, []);

  const handleEvent = useCallback(
    (evt) => {
      switch (evt.type) {
        case "thinking": {
          patchLast((m) => {
            const startedAt = m.thinkingStart || Date.now();
            return {
              thinking: (m.thinking || "") + (evt.delta || ""),
              thinkingLive: true,
              thinkingStart: startedAt,
              thinkingMs: Date.now() - startedAt,
            };
          });
          break;
        }
        case "content": {
          patchLast((m) => ({
            content: (m.content || "") + (evt.delta || ""),
            ...endThinking(m),
          }));
          break;
        }
        case "tool": {
          patchLast((m) => {
            const tools = [...(m.tools || [])];
            const idx = tools.findIndex((t) => t.id === evt.id);
            const next = {
              id: evt.id || uid(),
              name: evt.name,
              args: evt.args,
              status: evt.status || "running",
              result: evt.result,
              ms: evt.ms,
              ...(evt.map ? { map: evt.map } : {}),
              ...(evt.form ? { form: evt.form } : {}),
            };
            if (idx === -1) tools.push(next);
            else tools[idx] = { ...tools[idx], ...next };
            return { tools, ...endThinking(m) };
          });
          if (evt.map) {
            setSemanticMap(evt.map);
            setMapOpen(true);
          }
          break;
        }
        case "map": {
          if (!evt.map) break;
          patchLast(() => ({ questionMap: evt.map }));
          setSemanticMap(evt.map);
          setMapOpen(true);
          break;
        }
        case "stats": {
          patchLast(() => ({
            stats: {
              tokens: evt.tokens,
              ms: evt.durationMs,
              tps: evt.tokensPerSecond,
            },
          }));
          break;
        }
        case "error": {
          patchLast((m) => ({
            content: evt.message || "پاسخ ناتمام ماند.",
            isError: true,
            ...endThinking(m),
          }));
          break;
        }
        default:
          break;
      }
    },
    [patchLast],
  );

  const runCompletion = useCallback(
    async (history) => {
      setLoading(true);
      const startedAt = Date.now();
      patchLast(() => ({ responseStartedAt: startedAt }));

      const controller = new AbortController();
      abortRef.current = controller;
      // False once a newer request has replaced this one (e.g. "new chat" then send).
      const isCurrent = () => abortRef.current === controller;

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: toApiMessages(history),
            model: selectedModel,
            think: thinkEnabled,
          }),
          signal: controller.signal,
        });

        const contentType = res.headers.get("content-type") || "";

        // Fallback path: a non-streaming route that returns one JSON payload.
        if (!res.body || contentType.includes("application/json")) {
          const data = await res.json().catch(() => null);
          if (!res.ok || !data || data.error) {
            patchLast((m) => ({
              content: (data && data.error) || "درخواست با خطا مواجه شد.",
              isError: true,
              ...endThinking(m),
              ...(data && data.questionMap ? { questionMap: data.questionMap } : {}),
            }));
            // حتی اگر پاسخ خطا بود، شباهت سؤال کاربر را روی نقشه نشان بده.
            if (data && data.questionMap) {
              setSemanticMap(data.questionMap);
              setMapOpen(true);
            }
            return;
          }
          patchLast((m) => ({
            content: data.content || "",
            thinking: data.thinking || "",
            ...endThinking(m),
            ...(data.questionMap ? { questionMap: data.questionMap } : {}),
            tools: (data.toolLog || []).map((t) => ({
              id: uid(),
              name: t.name,
              args: t.args,
              status: "done",
              result: t.result,
              ...(t.map ? { map: t.map } : {}),
              ...(t.form ? { form: t.form } : {}),
            })),
          }));
          const maps = (data.toolLog || []).filter((t) => t.map);
          const shownMap =
            maps.length > 0 ? maps[maps.length - 1].map : data.questionMap;
          if (shownMap) {
            setSemanticMap(shownMap);
            setMapOpen(true);
          }
          return;
        }

        if (!res.ok) {
          patchLast((m) => ({
            content: `سرور با کد ${toPersianNumber(res.status)} پاسخ داد.`,
            isError: true,
            ...endThinking(m),
          }));
          return;
        }

        // Streaming path: newline-delimited JSON events.
        const consumeLine = (rawLine) => {
          const line = rawLine.trim();
          if (!line) return;
          const payload = line.startsWith("data:")
            ? line.slice(5).trim()
            : line;
          if (!payload || payload === "[DONE]") return;
          try {
            handleEvent(JSON.parse(payload));
          } catch {
            // Ignore malformed lines instead of killing the stream.
          }
        };

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          let newlineIndex;

          while ((newlineIndex = buffer.indexOf("\n")) !== -1) {
            consumeLine(buffer.slice(0, newlineIndex));
            buffer = buffer.slice(newlineIndex + 1);
          }
        }

        // Flush the tail: the final event (often "stats") may have no trailing newline.
        buffer += decoder.decode();
        consumeLine(buffer);
      } catch (err) {
        if (!isCurrent()) return;
        if (err.name === "AbortError") {
          patchLast((m) => ({
            ...endThinking(m),
            stopped: true,
            // "synthetic" keeps this placeholder out of the next request's history.
            ...(m.content
              ? {}
              : { content: "تولید پاسخ متوقف شد.", synthetic: true }),
          }));
        } else {
          patchLast((m) => ({
            content: "ارتباط با سرور قطع شد.",
            isError: true,
            ...endThinking(m),
          }));
        }
      } finally {
        if (isCurrent()) {
          patchLast((m) => ({
            ...endThinking(m),
            responseMs: Date.now() - (m.responseStartedAt || startedAt),
          }));
          setLoading(false);
          abortRef.current = null;
        }
      }
    },
    [selectedModel, thinkEnabled, handleEvent, patchLast],
  );

  /* ------------------------------------------------------------- actions */

  const resetTextarea = useCallback(() => {
    if (textareaRef.current) textareaRef.current.style.height = "auto";
  }, []);

  const send = useCallback(
    async (rawText, options = {}) => {
      const fromStarter = rawText !== undefined;
      const text = (fromStarter ? rawText : input).trim();
      if (!text || loading || !selectedModel) return;

      let baseMessages = messages;
      if (options.markForm) {
        const { messageId, toolId } = options.markForm;
        baseMessages = messages.map((m) =>
          m.id === messageId
            ? {
                ...m,
                tools: (m.tools || []).map((t) =>
                  t.id === toolId ? { ...t, formSubmitted: true } : t,
                ),
              }
            : m,
        );
      }

      const history = [...baseMessages, { id: uid(), role: "user", content: text }];

      setMessages([
        ...history,
        {
          id: uid(),
          role: "assistant",
          content: "",
          thinking: "",
          thinkingLive: false,
          tools: [],
        },
      ]);

      // A starter must not wipe a draft the person is typing.
      if (!fromStarter) {
        setInput("");
        resetTextarea();
      }
      setAtBottom(true);

      await runCompletion(history);
    },
    [input, loading, selectedModel, messages, runCompletion, resetTextarea],
  );

  const handleOrderSubmit = useCallback(
    (messageId, toolId, form, values) => {
      if (loading) return;
      const text = formatOrderDetailsMessage(form.orderRef, values);
      send(text, { markForm: { messageId, toolId } });
    },
    [loading, send],
  );

  const regenerate = useCallback(async () => {
    if (loading) return;
    const lastUserIndex = messages.map((m) => m.role).lastIndexOf("user");
    if (lastUserIndex === -1) return;

    const history = messages.slice(0, lastUserIndex + 1);
    setMessages([
      ...history,
      {
        id: uid(),
        role: "assistant",
        content: "",
        thinking: "",
        thinkingLive: false,
        tools: [],
      },
    ]);
    setAtBottom(true);
    await runCompletion(history);
  }, [loading, messages, runCompletion]);

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  async function logout() {
    if (loading) stop();
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
  }

  function newChat() {
    if (loading) stop();
    setMessages([]);
    setInput("");
    setSemanticMap(null);
    resetTextarea();
    setAtBottom(true);
  }

  function autoGrow(el) {
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 180) + "px";
  }

  function handleKeyDown(e) {
    // isComposing: Enter confirms an IME candidate and must not send.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  }

  // Esc stops generation from anywhere on the page.
  useEffect(() => {
    function onKey(e) {
      if (e.key === "Escape" && loading) stop();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [loading, stop]);

  /* ---------------------------------------------------------------- render */

  const lastIndex = messages.length - 1;
  const modelReady = Boolean(selectedModel);

  if (authLoading || !user) {
    return (
      <div className="viewport" dir="rtl" lang="fa">
        <div className="app auth-loading-screen">
          <div className="auth-loading">در حال بررسی وضعیت ورود…</div>
        </div>
      </div>
    );
  }

  return (
    <div className="viewport" dir="rtl" lang="fa">
      <div className="layout">
        <div className="app">
        <header className="topbar">
          <div className={`brand ${loading ? "busy" : ""}`}>
            <span className="brand-mark">چ</span>
            <div className="brand-text">
              <h1 className="brand-title">چت محلی</h1>
              <div className={`brand-state ${loading ? "busy" : ""}`}>
                {loading ? "در حال پاسخ دادن" : "آماده"}
              </div>
            </div>
          </div>

          <div className="model-slot">
            {modelsLoading ? (
              <span className="model-hint">در حال خواندن…</span>
            ) : modelsError || models.length === 0 ? (
              <button
                className="model-hint error link-btn"
                onClick={loadModels}
                title={modelsError || undefined}
                type="button"
              >
                {modelsError ? "تلاش دوباره" : "مدلی نیست"}
              </button>
            ) : (
              <ModelPicker
                models={models}
                value={selectedModel}
                onChange={setSelectedModel}
                disabled={loading}
              />
            )}
          </div>

          <span className="topbar-spacer" />

          <div className="topbar-tools">
            <button
              className="icon-btn"
              onClick={logout}
              title={`خروج از حساب (${toPersianNumber(user.phone)})`}
              aria-label="خروج از حساب"
              type="button"
            >
              <Icon.Logout />
            </button>

            <button
              className={`icon-btn ${mapOpen ? "on" : ""}`}
              onClick={() => setMapOpen((v) => !v)}
              title="نقشه‌ی معنی (بردارها)"
              aria-label="نقشه‌ی معنی"
              aria-pressed={mapOpen}
              type="button"
            >
              <Icon.Map />
            </button>

            <button
              className={`icon-btn ${thinkEnabled ? "on" : ""}`}
              onClick={() => setThinkEnabled((v) => !v)}
              disabled={loading}
              title={
                thinkEnabled ? "نمایش تفکر مدل: روشن" : "نمایش تفکر مدل: خاموش"
              }
              aria-label="نمایش تفکر مدل"
              type="button"
            >
              <Icon.Brain />
            </button>

            <button
              className="icon-btn"
              onClick={() => setTheme(isDark ? "light" : "dark")}
              title={isDark ? "تم روشن" : "تم تاریک"}
              aria-label={isDark ? "تغییر به تم روشن" : "تغییر به تم تاریک"}
              type="button"
            >
              {isDark ? <Icon.Sun /> : <Icon.Moon />}
            </button>

            <button
              className="icon-btn"
              onClick={newChat}
              title="گفت‌وگوی تازه"
              aria-label="گفت‌وگوی تازه"
              type="button"
            >
              <Icon.Plus />
            </button>
          </div>
        </header>

        <main className="transcript" ref={scrollRef} onScroll={handleScroll}>
          {messages.length === 0 ? (
            <div className="welcome">
              <h2>روی سخت‌افزار خودت، بدون اینترنت</h2>
              <p>
                یک سوال بنویس تا مدل انتخاب‌شده جواب بدهد. اگر مدل قابلیت
                استدلال داشته باشد، مراحل فکر کردنش هم همین‌جا نمایش داده
                می‌شود.
              </p>
              <div className="starters">
                {STARTERS.map((s) => (
                  <button
                    className="starter"
                    key={s}
                    onClick={() => send(s)}
                    disabled={!modelReady || loading}
                    type="button"
                  >
                    <span>{s}</span>
                    <Icon.Send className="starter-arrow" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="thread">
              {messages.map((m, i) =>
                m.role === "user" ? (
                  <div className="turn user" key={m.id || i}>
                    <div className="user-bubble">{m.content}</div>
                  </div>
                ) : (
                  <div className="turn assistant" key={m.id || i}>
                    <Answer
                      message={m}
                      isStreaming={loading && i === lastIndex}
                      onRegenerate={regenerate}
                      canRegenerate={!loading && i === lastIndex}
                      onOrderSubmit={handleOrderSubmit}
                    />
                  </div>
                ),
              )}
            </div>
          )}
        </main>

        <div className="composer-zone">
          {!atBottom && messages.length > 0 && (
            <button
              className="jump-btn"
              onClick={() => scrollToEnd("smooth")}
              type="button"
            >
              <Icon.Down />
              آخرین پیام
            </button>
          )}

          <div className="composer">
            <textarea
              ref={textareaRef}
              rows={1}
              placeholder={
                modelReady ? "پیام خود را بنویسید…" : "ابتدا یک مدل انتخاب کنید"
              }
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                autoGrow(e.target);
              }}
              onKeyDown={handleKeyDown}
              disabled={!modelReady}
            />

            {loading ? (
              <button
                className="stop-btn"
                onClick={stop}
                title="توقف"
                aria-label="توقف"
                type="button"
              >
                <Icon.Stop />
              </button>
            ) : (
              <button
                className="send-btn"
                onClick={() => send()}
                disabled={!input.trim() || !modelReady}
                title="ارسال"
                aria-label="ارسال"
                type="button"
              >
                <Icon.Send />
              </button>
            )}
          </div>

          <div className="composer-foot">
            <kbd>Enter</kbd> ارسال ·{" "}
            <span className="keys">
              <kbd>Shift</kbd>+<kbd>Enter</kbd>
            </span>{" "}
            خط جدید · <kbd>Esc</kbd> توقف · کاربر: {toPersianNumber(user.phone)}
          </div>
        </div>
        </div>

        <aside
          className={`map-panel ${mapOpen ? "open" : ""}`}
          aria-label="نقشه معنی محصولات"
        >
          <div className="map-head">
            <span className="map-title">نقشه‌ی معنی</span>
            <button
              className="icon-btn"
              onClick={() => setMapOpen(false)}
              title="بستن نقشه"
              aria-label="بستن نقشه"
              type="button"
            >
              <Icon.X />
            </button>
          </div>
          <div className="map-body">
            {semanticMap ? (
              <MapView map={semanticMap} />
            ) : (
              <div className="map-empty">
                <p>هنوز جست‌وجوی معنایی انجام نشده است.</p>
                <p>
                  سؤالی مثل «برای بازی چی خوبه؟» بپرس تا بردار سؤال و محصولات
                  اینجا رسم شود و ببینی کدام نزدیک‌تر است.
                </p>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
