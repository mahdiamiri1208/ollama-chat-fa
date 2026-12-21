// تنظیمات استقرار از متغیرهای محیطی خوانده می‌شوند تا بدون تغییر کد قابل کنترل باشند.

const DEFAULT_OLLAMA_BASE_URL = "http://127.0.0.1:11434";
const DEFAULT_EMBED_MODEL = "bge-m3";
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

/**
 * اگر ALLOWED_MODELS تنظیم نشده باشد null برمی‌گردد؛ یعنی همه‌ی مدل‌های Ollama مجازند.
 * @returns {string[] | null}
 */
export function getAllowedModels() {
  const raw = process.env.ALLOWED_MODELS;
  if (raw === undefined || raw.trim() === "") return null;
  const list = raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return list.length ? list : null;
}

/** @param {string} model @returns {boolean} */
export function isModelAllowed(model) {
  if (typeof model !== "string" || model.trim() === "") return false;
  const allowed = getAllowedModels();
  return allowed === null || allowed.includes(model);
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
