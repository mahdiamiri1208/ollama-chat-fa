import { loadDiscounts } from "./store.mjs";

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

/** @param {string} text @returns {string} */
function normalizeDigits(text) {
  return text
    .replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)));
}

const EMPTY_PLACEHOLDERS = new Set(["", "-", "—", "–", "ندارد", "بدون", "بدون کد تخفیف", "نامشخص", "none", "null", "n/a"]);

/**
 * @param {string | undefined} rawCode
 * @param {number} subtotal
 * @returns {{ ok: boolean, code?: string | null, amount?: number, total?: number, error?: string }}
 */
export function applyDiscount(rawCode, subtotal) {
  const cleaned = normalizeDigits(String(rawCode ?? "").trim()).toUpperCase();
  if (EMPTY_PLACEHOLDERS.has(cleaned)) {
    return { ok: true, code: null, amount: 0, total: subtotal };
  }
  const normalized = cleaned;

  const data = loadDiscounts();
  const rule = data?.codes?.[normalized];
  if (!rule || rule.active === false) {
    return { ok: false, error: "کد تخفیف معتبر نیست. لطفاً کد را بررسی کنید یا خالی بگذارید." };
  }

  const minOrder = typeof rule.min_order_toman === "number" ? rule.min_order_toman : 0;
  if (subtotal < minOrder) {
    return {
      ok: false,
      error: `این کد تخفیف برای سفارش‌های بالای ${minOrder.toLocaleString("fa-IR")} تومان است.`,
    };
  }

  let amount = 0;
  if (rule.type === "percent") {
    amount = Math.round((subtotal * rule.value) / 100);
  } else if (rule.type === "fixed") {
    amount = rule.value;
  } else {
    return { ok: false, error: "کد تخفیف معتبر نیست. لطفاً کد را بررسی کنید یا خالی بگذارید." };
  }

  if (typeof rule.max_discount_toman === "number") {
    amount = Math.min(amount, rule.max_discount_toman);
  }
  amount = Math.max(0, Math.min(Math.round(amount), subtotal));

  return {
    ok: true,
    code: normalized,
    amount,
    total: subtotal - amount,
  };
}
