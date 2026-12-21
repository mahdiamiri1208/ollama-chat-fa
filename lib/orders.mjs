// رجیستری سفارش‌های در انتظار تأیید و تأییدشده.
// سفارش فقط زمانی نهایی می‌شود که کد تأیید در پیام خود کاربر باشد؛ این چک
// سمت سرور است تا مدل نتواند به‌جای کاربر سفارش را تأیید کند.

const PENDING_TTL_MS = 15 * 60 * 1000;
// بدون کاراکترهای مبهم مثل I/O/0/1 تا کد در چت اشتباه خوانده نشود.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 5;

/** @type {Map<string, import("./types.mjs").PendingOrder>} */
const pendingOrders = new Map();
/** @type {Map<string, import("./types.mjs").PendingOrder>} */
const confirmedOrders = new Map();

function makeUniqueCode() {
  let code = "";
  do {
    code = "";
    for (let i = 0; i < CODE_LENGTH; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
  } while (pendingOrders.has(code) || confirmedOrders.has(code));
  return code;
}

/**
 * @param {number} [now]
 */
function cleanupExpired(now = Date.now()) {
  for (const [code, order] of pendingOrders) {
    if (now - order.createdAt > PENDING_TTL_MS) pendingOrders.delete(code);
  }
}

/**
 * @param {{ product: import("./types.mjs").Product, quantity: number }} input
 * @returns {import("./types.mjs").PendingOrder}
 */
export function createPendingOrder({ product, quantity }) {
  cleanupExpired();
  const code = makeUniqueCode();
  /** @type {import("./types.mjs").PendingOrder} */
  const order = {
    code,
    productId: product.id,
    productName: product.name,
    unitPrice: product.price,
    quantity,
    total: product.price * quantity,
    createdAt: Date.now(),
    status: "pending",
  };
  pendingOrders.set(code, order);
  return order;
}

// getProduct برای بررسی موجودی در لحظه‌ی تأیید تزریق می‌شود.
/**
 * @param {string} code
 * @param {string | undefined} lastUserText
 * @param {(id: string) => import("./types.mjs").Product | null} getProduct
 * @returns {{ ok: boolean, order?: import("./types.mjs").PendingOrder, error?: string }}
 */
export function confirmPendingOrder(code, lastUserText, getProduct) {
  const normalizedCode = String(code || "").trim().toUpperCase();
  if (!normalizedCode) {
    return { ok: false, error: "کد سفارش مشخص نشده است." };
  }

  const userMessage = String(lastUserText || "").toUpperCase();
  if (!userMessage.includes(normalizedCode)) {
    return {
      ok: false,
      error:
        "تأیید سفارش رد شد: کد تأیید باید در پیام خود کاربر باشد، نه درخواست مدل. از مشتری بخواه کد را در پیام بعدی بفرستد.",
    };
  }

  cleanupExpired();
  const order = pendingOrders.get(normalizedCode);
  if (!order) {
    return {
      ok: false,
      error:
        "سفارشی با این کد در انتظار تأیید نیست یا منقضی شده است. برای شروع دوباره prepare_order را صدا بزن.",
    };
  }

  const product = getProduct(order.productId);
  if (!product) {
    pendingOrders.delete(normalizedCode);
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

  pendingOrders.delete(normalizedCode);
  /** @type {import("./types.mjs").PendingOrder} */
  const confirmed = { ...order, status: "confirmed", confirmedAt: Date.now() };
  confirmedOrders.set(normalizedCode, confirmed);
  return { ok: true, order: confirmed };
}
