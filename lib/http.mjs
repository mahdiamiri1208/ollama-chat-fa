import crypto from "node:crypto";
import { getApiAuthToken, getRateLimit } from "./config.mjs";

/**
 * @param {any} body
 * @param {number} [status]
 * @param {Record<string, string>} [headers]
 * @returns {Response}
 */
export function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

/**
 * @param {Request} req
 * @returns {string}
 */
export function clientKey(req) {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0].trim();
    if (first) return first;
  }
  return req.headers.get("x-real-ip")?.trim() || "local";
}

/**
 * @param {Request} req
 * @returns {boolean}
 */
export function isAuthorized(req) {
  const token = getApiAuthToken();
  if (!token) return true;
  const header = req?.headers?.get?.("authorization") || "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return false;
  const provided = Buffer.from(match[1]);
  const expected = Buffer.from(token);
  return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
}

/** @type {Map<string, number[]>} */
const hits = new Map();

/**
 * @param {string} key
 * @returns {{ allowed: boolean, retryAfterSeconds: number }}
 */
export function checkRateLimit(key) {
  const { max, windowMs } = getRateLimit();
  const now = Date.now();
  const cutoff = now - windowMs;
  const recent = (hits.get(key) || []).filter((t) => t > cutoff);

  if (recent.length >= max) {
    hits.set(key, recent);
    const retryAfterMs = recent[0] + windowMs - now;
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
    };
  }

  recent.push(now);
  hits.set(key, recent);

  if (hits.size > 5000) {
    for (const [entryKey, list] of hits) {
      if (list.length === 0 || list[list.length - 1] <= cutoff) hits.delete(entryKey);
    }
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export function resetRateLimits() {
  hits.clear();
}

/**
 * بدنه‌ی درخواست را با سقف بایت می‌خواند تا درخواست‌های حجیم حافظه را اشغال نکنند.
 * @param {Request} req
 * @param {number} maxBytes
 * @returns {Promise<{ ok: true, text: string } | { ok: false, reason: "too_large" }>}
 */
export async function readBodyWithLimit(req, maxBytes) {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, reason: "too_large" };
  }
  if (!req.body) return { ok: true, text: "" };

  const reader = req.body.getReader();
  /** @type {Uint8Array[]} */
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false, reason: "too_large" };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(merged) };
}
