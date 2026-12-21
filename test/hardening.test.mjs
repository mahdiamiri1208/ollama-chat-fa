import test from "node:test";
import assert from "node:assert/strict";
import { startMockOllama } from "./helpers/mock-ollama.mjs";

const mock = await startMockOllama();
process.env.OLLAMA_BASE_URL = mock.url;
delete process.env.API_AUTH_TOKEN;
delete process.env.ALLOWED_MODELS;
delete process.env.RATE_LIMIT_MAX;
delete process.env.RATE_LIMIT_WINDOW_MS;
delete process.env.MAX_CHAT_BODY_BYTES;

const { POST: chatPost } = await import("../app/api/chat/route.js");
const { GET: getModels } = await import("../app/api/models/route.js");
const { GET: getHealth } = await import("../app/api/health/route.js");
const { resetRateLimits } = await import("../lib/http.mjs");

test.beforeEach(() => resetRateLimits());

test.afterEach(() => {
  resetRateLimits();
  process.env.OLLAMA_BASE_URL = mock.url;
  delete process.env.API_AUTH_TOKEN;
  delete process.env.ALLOWED_MODELS;
  delete process.env.RATE_LIMIT_MAX;
  delete process.env.RATE_LIMIT_WINDOW_MS;
  delete process.env.MAX_CHAT_BODY_BYTES;
});

test.after(() => mock.close());

const chatRequest = (body, headers = {}) =>
  new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

test("POST /api/chat rejects a model outside a configured allowlist before calling Ollama", async () => {
  process.env.ALLOWED_MODELS = "gpt-oss:20b,qwen3:8b";
  mock.reset();
  const res = await chatPost(
    chatRequest({ messages: [{ role: "user", content: "سلام" }], model: "evil-model:1b" }),
  );
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: "مدل انتخاب‌شده مجاز نیست." });
  assert.equal(mock.stats.chats, 0);

  const notString = await chatPost(
    chatRequest({ messages: [{ role: "user", content: "سلام" }], model: 123 }),
  );
  assert.equal(notString.status, 400);
});

test("POST /api/chat rejects malformed JSON and oversized bodies", async () => {
  const malformed = await chatPost(chatRequest("{not-json"));
  assert.equal(malformed.status, 400);
  assert.deepEqual(await malformed.json(), { error: "درخواست نامعتبر است." });

  process.env.MAX_CHAT_BODY_BYTES = "100";
  resetRateLimits();
  const huge = await chatPost(
    chatRequest({
      messages: [{ role: "user", content: "x".repeat(500) }],
      model: "gpt-oss:20b",
    }),
  );
  assert.equal(huge.status, 413);
  assert.deepEqual(await huge.json(), { error: "حجم درخواست بیش از حد مجاز است." });
});

test("optional bearer token protects /api/chat and /api/models", async () => {
  process.env.API_AUTH_TOKEN = "s3cret-token";

  const noAuth = await chatPost(chatRequest({ messages: [], model: "gpt-oss:20b" }));
  assert.equal(noAuth.status, 401);
  assert.equal(noAuth.headers.get("www-authenticate"), "Bearer");

  const wrongAuth = await chatPost(
    chatRequest({ messages: [], model: "gpt-oss:20b" }, { Authorization: "Bearer nope" }),
  );
  assert.equal(wrongAuth.status, 401);

  const badBodyWithAuth = await chatPost(
    chatRequest("{bad", { Authorization: "Bearer s3cret-token" }),
  );
  assert.equal(badBodyWithAuth.status, 400);

  const modelsNoAuth = await getModels(new Request("http://localhost/api/models"));
  assert.equal(modelsNoAuth.status, 401);

  const modelsAuth = await getModels(
    new Request("http://localhost/api/models", {
      headers: { Authorization: "Bearer s3cret-token" },
    }),
  );
  assert.equal(modelsAuth.status, 200);
  assert.deepEqual(await modelsAuth.json(), {
    models: ["gpt-oss:20b", "qwen3:8b", "llama3:8b"],
  });
});

test("POST /api/chat rate limits requests per client IP", async () => {
  process.env.RATE_LIMIT_MAX = "2";
  process.env.RATE_LIMIT_WINDOW_MS = "60000";
  resetRateLimits();

  const mk = (ip) => chatRequest("{bad", { "x-forwarded-for": ip });

  assert.equal((await chatPost(mk("10.0.0.1"))).status, 400);
  assert.equal((await chatPost(mk("10.0.0.1"))).status, 400);

  const limited = await chatPost(mk("10.0.0.1"));
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) >= 1);
  assert.match((await limited.json()).error, /بیش از حد مجاز/);

  const otherClient = await chatPost(mk("10.0.0.2"));
  assert.equal(otherClient.status, 400);
});

test("GET /api/models returns all Ollama models unless ALLOWED_MODELS is set", async () => {
  const defaults = await getModels(new Request("http://localhost/api/models"));
  assert.equal(defaults.status, 200);
  assert.deepEqual(await defaults.json(), {
    models: ["gpt-oss:20b", "qwen3:8b", "llama3:8b"],
  });

  process.env.ALLOWED_MODELS = "llama3:8b";
  const custom = await getModels(new Request("http://localhost/api/models"));
  assert.deepEqual(await custom.json(), { models: ["llama3:8b"] });
});

test("GET /api/health reports ok with reachable Ollama and present data files", async () => {
  const res = await getHealth();
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const body = await res.json();
  assert.equal(body.status, "ok");
  assert.deepEqual(body.checks, { ollama: "ok", storeData: "ok", embeddings: "ok" });
  assert.equal(typeof body.uptimeSeconds, "number");
});

test("GET /api/health reports degraded (503) when Ollama is unreachable", async () => {
  process.env.OLLAMA_BASE_URL = "http://127.0.0.1:1";
  const res = await getHealth();
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.status, "degraded");
  assert.notEqual(body.checks.ollama, "ok");
  assert.equal(body.checks.storeData, "ok");
});

test("POST /api/chat accepts any Ollama model by default and streams NDJSON events", async () => {
  mock.reset();
  const res = await chatPost(
    chatRequest({
      messages: [{ role: "user", content: "سلام" }],
      model: "llama3:8b",
      think: true,
    }),
  );
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") || "", /application\/x-ndjson/);

  const lines = (await res.text())
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));

  assert.ok(lines.some((e) => e.type === "thinking"));
  assert.ok(lines.some((e) => e.type === "content"));
  assert.ok(lines.some((e) => e.type === "tool" && e.status === "done"));
  assert.ok(lines.some((e) => e.type === "stats"));
  assert.equal(mock.stats.chatBodies.at(-1)?.model, "llama3:8b");
});
