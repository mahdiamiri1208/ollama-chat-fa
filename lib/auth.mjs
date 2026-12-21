import crypto from "node:crypto";

export const SESSION_COOKIE = "chat_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

/** @type {Map<string, { phone: string, createdAt: number }>} */
const users = new Map();
/** @type {Map<string, { phone: string, createdAt: number, expiresAt: number }>} */
const sessions = new Map();

/**
 * شماره موبایل ایرانی را با ارقام لاتین و فرمت 09xxxxxxxxx برمی‌گرداند؛
 * اگر معتبر نباشد null.
 * @param {string} input
 * @returns {string | null}
 */
export function normalizePhone(input) {
  let text = String(input ?? "")
    .trim()
    .replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)))
    .replace(/[\s\-()]/g, "");

  if (text.startsWith("+98")) text = `0${text.slice(3)}`;
  else if (text.startsWith("0098")) text = `0${text.slice(4)}`;
  else if (text.startsWith("98") && text.length === 12) text = `0${text.slice(2)}`;

  return /^09\d{9}$/.test(text) ? text : null;
}

/** @returns {string} */
export function getDemoOtpCode() {
  return String(process.env.DEMO_OTP_CODE || "123456").trim();
}

/**
 * @param {Request} req
 * @returns {Record<string, string>}
 */
function parseCookies(req) {
  const header = req?.headers?.get?.("cookie") || "";
  /** @type {Record<string, string>} */
  const cookies = {};
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) cookies[key] = decodeURIComponent(value);
  }
  return cookies;
}

/**
 * @param {Request} req
 * @returns {string | null}
 */
export function getSessionToken(req) {
  return parseCookies(req)[SESSION_COOKIE] || null;
}

/**
 * @param {Request} req
 * @returns {string | null}
 */
export function getSessionUser(req) {
  const token = getSessionToken(req);
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return session.phone;
}

/**
 * @param {string} phone
 * @returns {string}
 */
export function createSession(phone) {
  const now = Date.now();
  if (!users.has(phone)) users.set(phone, { phone, createdAt: now });
  for (const [token, session] of sessions) {
    if (session.expiresAt <= now) sessions.delete(token);
  }
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, { phone, createdAt: now, expiresAt: now + SESSION_TTL_MS });
  return token;
}

/** @param {string | null} token */
export function destroySession(token) {
  if (token) sessions.delete(token);
}

/**
 * @param {string} token
 * @returns {string}
 */
export function sessionCookie(token) {
  const secure = process.env.COOKIE_SECURE === "1" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${secure}`;
}

export function clearSessionCookie() {
  const secure = process.env.COOKIE_SECURE === "1" ? "; Secure" : "";
  return `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure}`;
}

export function resetAuthState() {
  users.clear();
  sessions.clear();
}
