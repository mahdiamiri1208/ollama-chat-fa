/** @type {Record<string, string>} */
export const CATEGORY_FA = {
  audio: "صوتی و صدا",
  power: "شارژ و برق",
  computing: "کامپیوتر و لپ‌تاپ",
  wearable: "پوشیدنی هوشمند",
  networking: "شبکه",
  smart_home: "خانه هوشمند",
  camera: "دوربین و امنیت",
  furniture: "مبلمان و صندلی",
};

/**
 * @param {string} text
 * @returns {string}
 */
export function normalizePersian(text) {
  return text
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[\u200c\u200f\u200e]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

// چکیده‌ی نظرات: تا `limit` جمله‌ی پرتکرار و متفاوت از نظرات کاربران.
// هم در متن embedding محصول استفاده می‌شود و هم در تطبیق کلیدواژه‌ای.
/**
 * @param {import("./types.mjs").Review[]} [reviews]
 * @param {number} [limit]
 * @returns {string[]}
 */
export function reviewDigest(reviews = [], limit = 4) {
  const freq = new Map();
  for (const r of reviews) {
    for (const sentence of String(r.text || "").split(/[.!؟?]+/)) {
      const text = sentence.replace(/\s+/g, " ").trim();
      if (text.length < 20) continue;
      freq.set(text, (freq.get(text) || 0) + 1);
    }
  }
  const sorted = [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .map((entry) => entry[0].slice(0, 120));

  const picked = [];
  for (const sentence of sorted) {
    const head = sentence.slice(0, 25);
    if (picked.some((s) => s.includes(head) || sentence.includes(s.slice(0, 25)))) continue;
    picked.push(sentence);
    if (picked.length >= limit) break;
  }
  return picked;
}

// متن غنی‌شده‌ی محصول برای embedding و بازیابی: نام، دسته‌بندی، توضیح،
// مشخصات، امتیاز کاربران و چکیده‌ی نظرات.
/**
 * @param {import("./types.mjs").Product} product
 * @returns {string}
 */
export function productEmbeddingText(product) {
  const specs = Object.entries(product.specs || {})
    .map(([key, value]) => `${key}: ${value}`)
    .join("، ");
  const digest = reviewDigest(product.reviews);
  const category = CATEGORY_FA[product.category] || product.category;

  return [
    product.name,
    category ? `دسته‌بندی: ${category}` : "",
    product.description || "",
    specs ? `مشخصات: ${specs}` : "",
    typeof product.average_rating === "number"
      ? `امتیاز کاربران: ${product.average_rating} از ۵`
      : "",
    digest.length ? `تجربه خریداران: ${digest.join(". ")}` : "",
  ]
    .filter(Boolean)
    .join(". ");
}
