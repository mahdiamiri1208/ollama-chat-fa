// تنظیمات استقرار از متغیرهای محیطی خوانده می‌شوند تا بدون تغییر کد قابل کنترل باشند.

const DEFAULT_OLLAMA_BASE_URL = "http://127.0.0.1:11434";
const DEFAULT_EMBED_MODEL = "bge-m3";
const DEFAULT_ALLOWED_MODELS = ["gpt-oss:20b", "qwen3:8b"];
const DEFAULT_RATE_LIMIT_MAX = 30;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const DEFAULT_MAX_CHAT_BODY_BYTES = 1024 * 1024;

/** @returns {string} */
export function getOllamaBaseUrl() {
  return (process.env.OLLAMA_BASE_URL || DEFAULT_OLLAMA_BASE_URL).replace(/\/+$/, "");
}

/** @returns {string} */
export function getEmbedModel() {
  return process.env.OLLAMA_EMBED_MODEL || DEFAULT_EMBED_MODEL;
}

/** @returns {string[]} */
export function getAllowedModels() {
  const raw = process.env.ALLOWED_MODELS;
  if (raw === undefined || raw.trim() === "") return DEFAULT_ALLOWED_MODELS;
  const list = raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return list.length ? list : DEFAULT_ALLOWED_MODELS;
}

/** @param {string} model @returns {boolean} */
export function isModelAllowed(model) {
  return typeof model === "string" && getAllowedModels().includes(model);
}

/** @param {string | undefined} value @param {number} fallback @returns {number} */
function positiveNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** @returns {{ max: number, windowMs: number }} */
export function getRateLimit() {
  return {
    max: Math.max(1, Math.floor(positiveNumber(process.env.RATE_LIMIT_MAX, DEFAULT_RATE_LIMIT_MAX))),
    windowMs: positiveNumber(process.env.RATE_LIMIT_WINDOW_MS, DEFAULT_RATE_LIMIT_WINDOW_MS),
  };
}

/** @returns {number} */
export function getMaxChatBodyBytes() {
  return Math.max(
    1,
    Math.floor(positiveNumber(process.env.MAX_CHAT_BODY_BYTES, DEFAULT_MAX_CHAT_BODY_BYTES)),
  );
}

/** @returns {string} */
export function getApiAuthToken() {
  return (process.env.API_AUTH_TOKEN || "").trim();
}
