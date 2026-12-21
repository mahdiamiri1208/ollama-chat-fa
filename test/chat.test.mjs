import test from "node:test";
import assert from "node:assert/strict";
import { startMockOllama } from "./helpers/mock-ollama.mjs";

const mock = await startMockOllama();
process.env.OLLAMA_BASE_URL = mock.url;
const { streamAssistant } = await import("../lib/chat.mjs");

test.after(() => mock.close());

async function run(userText, { think = false, model = "gpt-oss:20b", signal } = {}) {
  mock.reset();
  const events = [];
  await streamAssistant({
    emit: (e) => events.push(e),
    messages: [{ role: "user", content: userText }],
    model,
    think,
    signal: signal ?? new AbortController().signal,
    lastUserText: userText,
  });
  return events;
}

const joined = (events, type) =>
  events
    .filter((e) => e.type === type)
    .map((e) => e.delta)
    .join("");

test("semantic tool path: streams thinking/content, tool lifecycle, tool map and stats; skips question embed", async () => {
  const events = await run("برای بازی چی خوبه؟");

  assert.equal(joined(events, "thinking"), "فکر کردن...");
  assert.equal(joined(events, "content"), "بر اساس داده‌های فروشگاه: نتیجه آماده است.");

  const toolEvents = events.filter((e) => e.type === "tool");
  assert.equal(toolEvents.length, 4, "2 tools × (running + done)");
  const finished = toolEvents.filter((e) => e.status === "done");
  assert.deepEqual(
    finished.map((t) => t.name),
    ["list_products", "search_products_semantic"],
  );
  assert.ok(finished.every((t) => typeof t.ms === "number"));

  // نقشه‌ی ابزار معنایی داخل رویداد tool می‌آید و رویداد map جداگانه‌ای ندارد.
  const semantic = finished.find((t) => t.name === "search_products_semantic");
  assert.equal(semantic.map.query, "لوازم گیمینگ");
  assert.equal(semantic.map.points.length, 35);
  assert.equal(events.filter((e) => e.type === "map").length, 0);

  const stats = events.find((e) => e.type === "stats");
  assert.deepEqual(stats, { type: "stats", tokens: 25, durationMs: 3500, tokensPerSecond: 10 });

  // همه‌ی ابزارها قبل از شروع متن نهایی تمام شده‌اند.
  const lastToolDone = events.map((e) => e.type === "tool" && e.status === "done").lastIndexOf(true);
  const firstContent = events.findIndex((e) => e.type === "content");
  assert.ok(lastToolDone < firstContent);

  // فقط embed عبارت ابزار به Ollama رفته؛ embed سؤال حذف شده است.
  assert.deepEqual(mock.stats.embeds, ["لوازم گیمینگ"]);
  assert.equal(mock.stats.chats, 2);
});

test("non-semantic tool path: question map is embedded once and sent before stats", async () => {
  const text = "قیمت‌ها رو بگو pricetool";
  const events = await run(text);

  const finished = events.filter((e) => e.type === "tool" && e.status !== "running");
  assert.equal(finished.length, 1);
  assert.equal(finished[0].name, "get_price_extremes");
  assert.equal(finished[0].status, "done");
  assert.match(finished[0].result, /ارزان‌ترین:/);
  assert.match(finished[0].result, /گران‌ترین:/);

  const mapEvent = events.find((e) => e.type === "map");
  assert.ok(mapEvent, "question map event should be emitted");
  assert.equal(mapEvent.map.query, text);
  assert.equal(mapEvent.map.points.length, 35);

  const mapIdx = events.findIndex((e) => e.type === "map");
  const statsIdx = events.findIndex((e) => e.type === "stats");
  assert.ok(mapIdx !== -1 && statsIdx !== -1 && mapIdx < statsIdx);
  assert.deepEqual(mock.stats.embeds, [text]);
});

test("plain answer: content streams and question map arrives without any tool", async () => {
  const text = "سلام plain";
  const events = await run(text);

  assert.equal(events.filter((e) => e.type === "tool").length, 0);
  assert.equal(joined(events, "content"), "پاسخ ساده است.");

  const mapEvent = events.find((e) => e.type === "map");
  assert.equal(mapEvent?.map.query, text);
  assert.deepEqual(events.find((e) => e.type === "stats"), {
    type: "stats",
    tokens: 8,
    durationMs: 1000,
    tokensPerSecond: 10,
  });
  assert.deepEqual(mock.stats.embeds, [text]);
  assert.equal(mock.stats.chats, 1);
});

test("bad JSON arguments are reported as a tool error and the loop continues", async () => {
  const events = await run("badargs");

  const finished = events.filter((e) => e.type === "tool" && e.status !== "running");
  assert.equal(finished.length, 1);
  assert.equal(finished[0].status, "error");
  assert.match(finished[0].result, /آرگومان‌های ابزار JSON معتبر نبود/);
  assert.equal(joined(events, "content"), "بر اساس داده‌های فروشگاه: نتیجه آماده است.");
  assert.equal(events.find((e) => e.type === "map")?.map.query, "badargs");
  assert.deepEqual(mock.stats.embeds, ["badargs"]);
});

test("unknown tool is reported as a tool error and the loop continues", async () => {
  const events = await run("unknowntool");

  const finished = events.filter((e) => e.type === "tool" && e.status !== "running");
  assert.equal(finished.length, 1);
  assert.equal(finished[0].status, "error");
  assert.equal(finished[0].result, "تابعی به اسم does_not_exist پیدا نشد.");
  assert.equal(joined(events, "content"), "بر اساس داده‌های فروشگاه: نتیجه آماده است.");
  assert.equal(events.find((e) => e.type === "map")?.map.query, "unknowntool");
});

test("tool loop stops at the iteration cap and falls back to the last tool result", async () => {
  const events = await run("LOOP_FOREVER");

  assert.equal(mock.stats.chats, 6);
  const finished = events.filter((e) => e.type === "tool" && e.status === "done");
  assert.equal(finished.length, 6);
  assert.equal(finished[0].name, "get_price_extremes");

  const content = joined(events, "content");
  assert.ok(content.startsWith("بر اساس داده‌های فروشگاه:\n"));
  assert.ok(content.includes("ارزان‌ترین:"));

  assert.equal(events.find((e) => e.type === "stats")?.tokens, 60);
  assert.deepEqual(mock.stats.embeds, ["LOOP_FOREVER"]);
});

test("duplicate tool_calls across stream chunks are executed only once", async () => {
  const events = await run("DUP_TOOL");

  const running = events.filter((e) => e.type === "tool" && e.status === "running");
  const finished = events.filter((e) => e.type === "tool" && e.status !== "running");
  assert.equal(running.length, 1);
  assert.equal(finished.length, 1);
  assert.equal(finished[0].name, "get_price_extremes");

  const followUp = mock.stats.chatBodies[1].messages.filter((m) => m.role === "tool");
  assert.equal(followUp.length, 1);
  assert.equal(mock.stats.chats, 2);
});

test("identical question reuses the cached embedding", async () => {
  const text = "تکرار plain";

  const first = await run(text);
  assert.deepEqual(mock.stats.embeds, [text]);
  assert.equal(first.find((e) => e.type === "map")?.map.query, text);

  const second = await run(text);
  assert.equal(mock.stats.embeds.length, 0, "second call must not embed again");
  assert.equal(second.find((e) => e.type === "map")?.map.query, text);
});

test("slow embedding is cut off by the question-map timeout without blocking completion", async () => {
  const started = Date.now();
  const events = await run("سؤال slowmap");
  const elapsed = Date.now() - started;

  assert.ok(elapsed >= 1900, `expected the 2s timeout to be awaited, took ${elapsed}ms`);
  assert.ok(elapsed < 2900, `stream must not wait for the 3s embed, took ${elapsed}ms`);
  assert.equal(events.find((e) => e.type === "map"), undefined);
  assert.equal(joined(events, "content"), "پاسخ ساده است.");
  assert.ok(events.find((e) => e.type === "stats"));
  assert.deepEqual(mock.stats.embeds, ["سؤال slowmap"]);
});

test("upstream Ollama error rejects with the status code in the message", async () => {
  await assert.rejects(
    () => run("fail500"),
    (err) => /Ollama با کد 500 پاسخ داد/.test(err.message),
  );
});

test("transient 502 from the gateway is retried", async () => {
  const events = await run("fail502once");
  assert.equal(mock.stats.chats, 2);
  assert.equal(joined(events, "content"), "پاسخ ساده است.");
});

test("aborting the signal stops the stream with AbortError", async () => {
  mock.reset();
  const controller = new AbortController();
  const events = [];
  const text = "ABORTME";

  const promise = streamAssistant({
    emit: (e) => events.push(e),
    messages: [{ role: "user", content: text }],
    model: "gpt-oss:20b",
    think: false,
    signal: controller.signal,
    lastUserText: text,
  });
  setTimeout(() => controller.abort(), 150);

  await assert.rejects(promise, (err) => err.name === "AbortError");
  assert.ok(events.some((e) => e.type === "thinking"), "stream should have started before abort");
});
