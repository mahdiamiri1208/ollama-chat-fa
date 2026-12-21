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

const DIACRITICS = /[\u064B-\u065F\u0670\u0640]/g;
const ZERO_WIDTH = /[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g;

/**
 * نرمال‌سازی عمومی فارسی برای تطبیق متن: یکسان‌سازی حروف عربی/فارسی،
 * حذف اعراب و کشیدگی، یکسان‌سازی آ/ا و تبدیل فاصله‌ی مجازی به فاصله.
 * @param {string} text
 * @returns {string}
 */
export function normalizePersian(text) {
  return String(text ?? "")
    .replace(DIACRITICS, "")
    .replace(/[يىئ]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[ةۀ]/g, "ه")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(ZERO_WIDTH, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * متن را به توکن‌های حرفی/عددی نرمال‌شده می‌شکند.
 * @param {string} text
 * @returns {string[]}
 */
export function tokenizePersian(text) {
  return normalizePersian(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/**
 * فاصله‌ی ویرایشی Damerau-Levenshtein (جابه‌جایی دو حرف مجاور یک ویرایش است).
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function editDistance(a, b) {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d = Array.from({ length: rows }, () => new Array(cols).fill(0));
  for (let i = 0; i < rows; i++) d[i][0] = i;
  for (let j = 0; j < cols; j++) d[0][j] = j;

  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

/**
 * شباهت دو توکن بین ۰ تا ۱ بر اساس فاصله‌ی ویرایشی.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function tokenSimilarity(a, b) {
  if (!a || !b) return 0;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - editDistance(a, b) / maxLen;
}

// توکن‌های کوتاه‌تر از ۴ حرف تطبیق فازی نمی‌گیرند تا کلمات کوتاه اشتباهی
// به هم شبیه نشوند؛ برای ۴ حرف یک ویرایش و برای ۶ حرف تا دو ویرایش مجاز است.
const FUZZY_MIN_LENGTH = 4;
const FUZZY_MIN_SIMILARITY = 0.62;
const FUZZY_MAX_EDITS = 2;

/**
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
export function fuzzyTokenMatch(a, b) {
  if (a === b) return true;
  const minLen = Math.min(a.length, b.length);
  if (minLen < FUZZY_MIN_LENGTH) return false;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen - minLen > 2) return false;
  const dist = editDistance(a, b);
  return dist <= FUZZY_MAX_EDITS && 1 - dist / maxLen >= FUZZY_MIN_SIMILARITY;
}

const SUFFIXES = ["های", "ها", "مان", "تان", "شان", "ام", "ات", "اش", "م", "ت", "ش", "ی"];

/**
 * @param {string} token
 * @returns {string[]}
 */
export function tokenVariants(token) {
  const variants = new Set([token]);
  for (const suffix of SUFFIXES) {
    if (token.endsWith(suffix)) {
      const stem = token.slice(0, -suffix.length);
      if (stem.length >= 3) variants.add(stem);
    }
  }
  return [...variants];
}

/**
 * آیا یک واریانت توکن با حداقل یکی از توکن‌های متن تطبیق دارد؟
 * تطبیق مرحله‌ای: برابری کامل، پیشوند/زیررشته برای کلمات بلندتر، و فازی برای غلط املایی.
 * @param {string} variant
 * @param {string[]} haystackTokens
 * @returns {boolean}
 */
export function tokenMatchesHaystack(variant, haystackTokens) {
  if (!variant) return false;
  for (const token of haystackTokens) {
    if (token === variant) return true;
    if (variant.length >= 3 && token.startsWith(variant)) return true;
    if (variant.length >= 4 && token.includes(variant)) return true;
    if (variant.length >= FUZZY_MIN_LENGTH && fuzzyTokenMatch(variant, token)) return true;
  }
  return false;
}

/**
 * همه‌ی کلمات کلیدواژه باید با توکن‌های متن تطبیق داشته باشند.
 * @param {string} keyword
 * @param {string[]} haystackTokens
 * @returns {boolean}
 */
export function keywordMatchesHaystack(keyword, haystackTokens) {
  const words = tokenizePersian(keyword);
  if (words.length === 0) return true;
  return words.every((word) =>
    tokenVariants(word).some((variant) => tokenMatchesHaystack(variant, haystackTokens)),
  );
}

// چکیده‌ی نظرات: تا `limit` جمله‌ی پرتکرار و متفاوت از نظرات کاربران.
// هم در متن embedding محصول استفاده می‌شود و هم در تطبیق کلیدواژه‌ای.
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
