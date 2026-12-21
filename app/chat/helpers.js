export const PREFERRED_DEFAULT = "gpt-oss:20b";
export const STORAGE_KEY = "ollama-chat/v1";

export const STARTERS = [
  "برای بازی و گیمینگ چی پیشنهاد می‌کنی؟",
  "ارزان‌ترین محصول فروشگاه چیه؟",
  "هدفون آریا X2 موجوده؟",
];

// Raw HTML from the model is rendered (rehype-raw), so block the elements that
// can load remote content or run code. Tool output such as file contents can
// contain prompt-injected HTML.
export const BLOCKED_HTML = [
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "form",
  "link",
  "meta",
  "base",
];

/* ---------------------------------------------------------------- helpers */

export const uid = () => Math.random().toString(36).slice(2, 10);

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

// Convert Latin digits to Persian ones and use the Persian decimal separator.
export function toPersianNumber(value) {
  return String(value)
    .replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)])
    .replace(".", "٫");
}

export function formatSeconds(ms) {
  if (ms === null || ms === undefined) return "";
  return `${toPersianNumber((ms / 1000).toFixed(1))} ثانیه`;
}

export function formatShortDuration(ms) {
  if (!ms && ms !== 0) return "";
  if (ms < 1000) return `${toPersianNumber(Math.round(ms))} میلی‌ثانیه`;
  return formatSeconds(ms);
}

export function userStorageKey(phone) {
  return phone ? `${STORAGE_KEY}:${phone}` : STORAGE_KEY;
}

export function loadState(key = STORAGE_KEY) {
  if (typeof window === "undefined") return null;
  try {
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch {
    return null;
  }
}

export function saveState(patch, key = STORAGE_KEY) {
  if (typeof window === "undefined") return;
  try {
    const current = loadState(key) || {};
    localStorage.setItem(key, JSON.stringify({ ...current, ...patch }));
  } catch {
    // Storage can be full or blocked; persistence is a convenience, not a requirement.
  }
}

const LATIN_DIGITS = "0123456789";

export function toLatinDigits(value) {
  return String(value ?? "")
    .replace(/[۰-۹]/g, (d) => LATIN_DIGITS[PERSIAN_DIGITS.indexOf(d)])
    .replace(/[٠-٩]/g, (d) => LATIN_DIGITS["٠١٢٣٤٥٦٧٨٩".indexOf(d)]);
}

export function formatOrderDetailsMessage(orderRef, values) {
  const line = (label, value) => `${label}: ${value || "-"}`;
  return [
    `اطلاعات سفارش (شناسه: ${orderRef}):`,
    line("استان", values.province),
    line("شهر", values.city),
    line("خیابان", values.street),
    line("کوچه", values.alley),
    line("پلاک", values.plaque),
    line("واحد", values.unit),
    line("کد پستی", toLatinDigits(values.postal_code)),
    line("کد تخفیف", values.discount_code ? toLatinDigits(values.discount_code) : "-"),
    "",
    "لطفاً این اطلاعات را با ابزار submit_order_details برای همین شناسه ثبت کن و کد تأیید را به من بده.",
  ].join("\n");
}

// Patch that closes the thinking phase and freezes its final duration.
export function endThinking(m) {
  if (!m.thinkingLive) return { thinkingLive: false };
  return {
    thinkingLive: false,
    thinkingMs: Date.now() - (m.thinkingStart || Date.now()),
  };
}

// Error notes and placeholders are UI-only; they must not be sent back to the
// model as if it had said them.
export function toApiMessages(history) {
  return history
    .filter((m) => m.content && !m.isError && !m.synthetic)
    .map(({ role, content }) => ({ role, content }));
}
