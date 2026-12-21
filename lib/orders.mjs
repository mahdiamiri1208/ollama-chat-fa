// رجیستری سفارش‌ها: پیش‌نویس → ثبت آدرس/کد تخفیف → تأیید نهایی با کد.
// تأیید نهایی فقط وقتی انجام می‌شود که کد تأیید در پیام خود کاربر باشد و
// سفارش متعلق به همان کاربر واردشده باشد.
import { applyDiscount } from "./discounts.mjs";

const PENDING_TTL_MS = 15 * 60 * 1000;
// بدون کاراکترهای مبهم مثل I/O/0/1 تا کد در چت اشتباه خوانده نشود.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 5;

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

/** @type {Map<string, import("./types.mjs").PendingOrder>} */
const pendingOrders = new Map();
/** @type {Map<string, import("./types.mjs").PendingOrder>} */
const confirmedOrders = new Map();

/** @param {string} text */
function normalizeDigits(text) {
  return text
    .replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)));
}

function makeUniqueCode() {
  let code = "";
  do {
    code = "";
    for (let i = 0; i < CODE_LENGTH; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
  } while (
    pendingOrders.has(code) ||
    pendingOrdersHasCode(pendingOrders, code) ||
    confirmedOrders.has(code)
  );
  return code;
}

/**
 * @param {Map<string, import("./types.mjs").PendingOrder>} map
 * @param {string} code
 */
function pendingOrdersHasCode(map, code) {
  for (const order of map.values()) {
    if (order.confirmationCode === code) return true;
  }
  return false;
}

/** @param {number} [now] */
function cleanupExpired(now = Date.now()) {
  for (const [code, order] of pendingOrders) {
    if (now - order.createdAt > PENDING_TTL_MS) pendingOrders.delete(code);
  }
}

/**
 * @param {{ user: string, product: import("./types.mjs").Product, quantity: number }} input
 * @returns {import("./types.mjs").PendingOrder}
 */
export function createPendingOrder({ user, product, quantity }) {
  cleanupExpired();
  const code = makeUniqueCode();
  const subtotal = product.price * quantity;
  /** @type {import("./types.mjs").PendingOrder} */
  const order = {
    code,
    confirmationCode: null,
    user,
    productId: product.id,
    productName: product.name,
    unitPrice: product.price,
    quantity,
    subtotal,
    total: subtotal,
    discountAmount: 0,
    discountCode: null,
    address: null,
    createdAt: Date.now(),
    status: "draft",
  };
  pendingOrders.set(code, order);
  return order;
}

const EMPTY_PLACEHOLDERS = new Set(["-", "—", "–", "ندارد", "بدون", "نامشخص", "none", "null", "n/a"]);

/**
 * @param {Record<string, any>} details
 * @returns {{ ok: boolean, address?: import("./types.mjs").OrderAddress, error?: string }}
 */
export function normalizeAddress(details) {
  const clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
  const cleanOptional = (value) => {
    const text = clean(value);
    return EMPTY_PLACEHOLDERS.has(text.toLowerCase()) ? "" : text;
  };
  const province = clean(details.province);
  const city = clean(details.city);
  const street = clean(details.street);
  const plaque = clean(details.plaque);
  const alley = cleanOptional(details.alley);
  const unit = cleanOptional(details.unit);
  const postalCode = normalizeDigits(clean(details.postal_code)).replace(/[\s-]/g, "");

  if (!province || !city || !street || !plaque) {
    return { ok: false, error: "استان، شهر، خیابان و پلاک را کامل وارد کنید." };
  }
  if (!/^\d{10}$/.test(postalCode)) {
    return { ok: false, error: "کد پستی باید ۱۰ رقم باشد." };
  }
  if (
    province.length > 100 ||
    city.length > 100 ||
    street.length > 200 ||
    alley.length > 200 ||
    plaque.length > 50 ||
    unit.length > 50
  ) {
    return { ok: false, error: "یکی از فیلدهای آدرس بیش از حد طولانی است." };
  }

  return {
    ok: true,
    address: {
      province,
      city,
      street,
      alley: alley || null,
      plaque,
      unit: unit || null,
      postalCode,
    },
  };
}

/**
 * ثبت آدرس و کد تخفیف برای پیش‌نویس سفارش و تولید کد تأیید.
 * @param {string} code شناسه‌ی پیش‌نویس سفارش
 * @param {string | null | undefined} user
 * @param {Record<string, any>} details
 * @param {(id: string) => import("./types.mjs").Product | null} getProduct
 * @returns {{ ok: boolean, order?: import("./types.mjs").PendingOrder, error?: string, retryable?: boolean }}
 */
export function submitPendingOrderDetails(code, user, details, getProduct) {
  const normalizedRef = String(code || "").trim().toUpperCase();
  if (!user) {
    return { ok: false, error: "برای ثبت سفارش ابتدا باید وارد حساب کاربری خود شوید." };
  }
  if (!normalizedRef) {
    return { ok: false, error: "شناسه سفارش مشخص نشده است." };
  }

  cleanupExpired();
  const order = pendingOrders.get(normalizedRef);
  if (!order) {
    return {
      ok: false,
      error:
        "سفارشی با این شناسه پیدا نشد یا منقضی شده است. لطفاً دوباره prepare_order را صدا بزن.",
    };
  }
  if (order.user !== user) {
    return { ok: false, error: "این سفارش متعلق به حساب کاربری شما نیست." };
  }
  if (order.status !== "draft") {
    return { ok: false, error: "اطلاعات این سفارش قبلاً ثبت شده است." };
  }

  const product = getProduct(order.productId);
  if (!product) {
    pendingOrders.delete(normalizedRef);
    return { ok: false, error: `محصول «${order.productName}» دیگر در فهرست فروشگاه نیست.` };
  }
  if (product.stock < order.quantity) {
    return {
      ok: false,
      error: `موجودی کافی نیست: از «${order.productName}» فقط ${product.stock} عدد موجود است.`,
    };
  }

  const addressResult = normalizeAddress(details || {});
  if (!addressResult.ok) {
    return { ok: false, error: addressResult.error, retryable: true };
  }

  const discount = applyDiscount(details?.discount_code, order.subtotal);
  if (!discount.ok) {
    return { ok: false, error: discount.error, retryable: true };
  }

  order.confirmationCode = makeUniqueCode();
  order.address = addressResult.address || null;
  order.discountCode = discount.code ?? null;
  order.discountAmount = discount.amount ?? 0;
  order.total = discount.total ?? order.subtotal;
  order.status = "pending";
  order.updatedAt = Date.now();
  return { ok: true, order };
}

// getProduct برای بررسی موجودی در لحظه‌ی تأیید تزریق می‌شود.
/**
 * @param {string} code کد تأیید
 * @param {string | undefined} lastUserText
 * @param {(id: string) => import("./types.mjs").Product | null} getProduct
 * @param {string | null | undefined} user
 * @returns {{ ok: boolean, order?: import("./types.mjs").PendingOrder, error?: string }}
 */
export function confirmPendingOrder(code, lastUserText, getProduct, user) {
  const normalizedCode = String(code || "").trim().toUpperCase();
  if (!normalizedCode) {
    return { ok: false, error: "کد سفارش مشخص نشده است." };
  }
  if (!user) {
    return { ok: false, error: "برای تأیید سفارش ابتدا باید وارد حساب کاربری خود شوید." };
  }

  cleanupExpired();
  /** @type {import("./types.mjs").PendingOrder | null} */
  let order = null;
  for (const candidate of pendingOrders.values()) {
    if (candidate.confirmationCode === normalizedCode) {
      order = candidate;
      break;
    }
  }

  if (!order) {
    const draft = pendingOrders.get(normalizedCode);
    if (draft && draft.user === user && draft.status === "draft") {
      return {
        ok: false,
        error:
          "ابتدا اطلاعات آدرس و کد تخفیف را از طریق فرم ثبت کنید تا کد تأیید نهایی صادر شود.",
      };
    }
    return {
      ok: false,
      error:
        "سفارشی با این کد در انتظار تأیید نیست یا منقضی شده است. برای شروع دوباره prepare_order را صدا بزن.",
    };
  }

  if (order.user !== user) {
    return { ok: false, error: "این سفارش متعلق به حساب کاربری شما نیست." };
  }
  if (order.status !== "pending" || !order.address) {
    return {
      ok: false,
      error:
        "ابتدا اطلاعات آدرس و کد تخفیف را از طریق فرم ثبت کنید تا کد تأیید نهایی صادر شود.",
    };
  }

  const userMessage = String(lastUserText || "").toUpperCase();
  if (!userMessage.includes(normalizedCode)) {
    return {
      ok: false,
      error:
        "تأیید سفارش رد شد: کد تأیید باید در پیام خود کاربر باشد، نه درخواست مدل. از مشتری بخواه کد را در پیام بعدی بفرستد.",
    };
  }

  const product = getProduct(order.productId);
  if (!product) {
    pendingOrders.delete(order.code);
    return {
      ok: false,
      error: `محصول «${order.productName}» دیگر در فهرست فروشگاه نیست.`,
    };
  }
  if (product.stock < order.quantity) {
    return {
      ok: false,
      error: `تأیید ممکن نیست: از «${order.productName}» فقط ${product.stock} عدد موجود است.`,
    };
  }

  pendingOrders.delete(order.code);
  /** @type {import("./types.mjs").PendingOrder} */
  const confirmed = { ...order, status: "confirmed", confirmedAt: Date.now() };
  confirmedOrders.set(normalizedCode, confirmed);
  return { ok: true, order: confirmed };
}

export function resetOrders() {
  pendingOrders.clear();
  confirmedOrders.clear();
}
