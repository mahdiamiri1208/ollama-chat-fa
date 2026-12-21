import fs from "node:fs";
import path from "node:path";
import { embedTexts } from "./ollama.mjs";
import { loadStoreData } from "./store.mjs";
import { normalizePersian, productEmbeddingText } from "./product-text.mjs";

const DATA_DIR = path.join(process.cwd(), "data");
const INDEX_PATH = path.join(DATA_DIR, "embeddings.json");

const DEFAULT_TOP_K = 5;
const DEFAULT_THRESHOLD = 0.45;
// در محدوده‌ی مرزی (بین دو آستانه) شاهد کلیدواژه‌ای لازم است تا تطبیق‌های
// معناییِ ضعیف و بی‌ربط (مثل «یخچال فریزر» و «پایه خنک‌کننده») پذیرفته نشوند،
// ولی نیازهای بدون واژه‌ی مشترک (مثل «پشتم موقع کار درد می‌گیره») از دست نروند.
const STRONG_THRESHOLD = 0.49;
// تقویت کوچک امتیاز معنایی با شاهد کلیدواژه‌ای برای رتبه‌بندی نتایج.
const LEXICAL_RERANK_BOOST = 0.02;

/** @type {{ mtimeMs: number, index: import("./types.mjs").EmbeddingIndex | null }} */
let cache = { mtimeMs: 0, index: null };

// بردار سؤال‌های تکراری (مثل regenerate یا تکرار همان عبارت ابزار) دوباره ساخته نشود.
const EMBED_CACHE_LIMIT = 32;
/** @type {Map<string, number[]>} */
const embedCache = new Map();

/**
 * @param {string} query
 * @param {AbortSignal} [signal]
 * @returns {Promise<number[]>}
 */
async function embedQuery(query, signal) {
  const key = query.trim();
  const hit = embedCache.get(key);
  if (hit) {
    embedCache.delete(key);
    embedCache.set(key, hit);
    return hit;
  }
  const [vector] = await embedTexts([query], signal);
  embedCache.set(key, vector);
  if (embedCache.size > EMBED_CACHE_LIMIT) {
    embedCache.delete(embedCache.keys().next().value);
  }
  return vector;
}

const STOPWORDS = new Set([
  "برای", "از", "به", "با", "در", "که", "را", "و", "یا", "تا", "این", "آن",
  "یه", "یک", "چی", "چیه", "چیست", "چه", "چطور", "چطوری", "چگونه", "من",
  "تو", "او", "ما", "شما", "رو", "هم", "نه", "بله", "لطفا", "میخوام", "است",
  "هست", "دارم", "داره", "بده", "بگو", "چند", "کدوم", "کدام", "بهترین",
  "خوبه", "خوبی", "خوب", "می", "برو", "بخر", "بگیر",
]);
const SUFFIXES = ["های", "ها", "مان", "تان", "شان", "ام", "ات", "اش", "م", "ت", "ش", "ی"];

/**
 * @param {string} query
 * @returns {string[]}
 */
function queryTokens(query) {
  return normalizePersian(query)
    .split(" ")
    .map((token) => token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter((token) => token.length >= 2 && !STOPWORDS.has(token));
}

/**
 * @param {string} token
 * @returns {string[]}
 */
function tokenVariants(token) {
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
 * @param {string[]} tokens
 * @param {string} haystack
 * @returns {number}
 */
function lexicalScore(tokens, haystack) {
  if (tokens.length === 0) return 0;
  let matched = 0;
  for (const token of tokens) {
    if (tokenVariants(token).some((v) => v.length >= 3 && haystack.includes(v))) {
      matched++;
    }
  }
  return matched / tokens.length;
}

/**
 * @returns {import("./types.mjs").EmbeddingIndex | null}
 */
function loadIndex() {
  let stat;
  try {
    stat = fs.statSync(INDEX_PATH);
  } catch {
    return null;
  }
  if (!cache.index || cache.mtimeMs !== stat.mtimeMs) {
    /** @type {any} */
    let index;
    try {
      index = JSON.parse(fs.readFileSync(INDEX_PATH, "utf-8"));
    } catch {
      return null;
    }
    const valid =
      Array.isArray(index?.products) &&
      index.products.every((p) => Array.isArray(p.vector)) &&
      Array.isArray(index.mean) &&
      Array.isArray(index.components);
    if (!valid) return null;

    for (const p of index.products) {
      p.norm = Math.sqrt(p.vector.reduce((s, x) => s + x * x, 0));
    }
    cache = { mtimeMs: stat.mtimeMs, index };
  }
  return cache.index;
}

/**
 * @param {number[]} a
 * @param {number[]} b
 * @param {number} [normA]
 * @param {number} [normB]
 * @returns {number}
 */
export function cosineSimilarity(a, b, normA, normB) {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  const na = normA ?? Math.sqrt(a.reduce((s, x) => s + x * x, 0));
  const nb = normB ?? Math.sqrt(b.reduce((s, x) => s + x * x, 0));
  if (na === 0 || nb === 0) return 0;
  return dot / (na * nb);
}

/**
 * @param {number[]} vector
 * @param {import("./types.mjs").EmbeddingIndex} index
 * @returns {number[]}
 */
function projectQuery(vector, index) {
  const centered = vector.map((x, j) => x - index.mean[j]);
  // components تا سه مؤلفه دارند؛ اگر ایندکس قدیمی باشد فقط دو مقدار برمی‌گردد.
  return index.components.map((u) =>
    Number(centered.reduce((s, x, j) => s + x * u[j], 0).toFixed(4)),
  );
}

// خروجی: { text, map } — text برای مدل، map برای نقشه‌ی رابط کاربری.
/**
 * @param {string} query
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<import("./types.mjs").ToolResult>}
 */
export async function semanticSearch(query, { signal } = {}) {
  const index = loadIndex();
  if (!index) {
    return {
      text: "خطا: فایل بردارها (data/embeddings.json) ساخته نشده است. ابتدا دستور npm run embed اجرا شود.",
    };
  }

  // قیمت/موجودی و متن محصول فقط برای نتیجه و تطبیق کلیدواژه‌ای است؛ بدون
  // آن‌ها هم جست‌وجوی برداری کار می‌کند.
  const store = loadStoreData();
  /** @type {Map<string, import("./types.mjs").Product>} */
  const byId = new Map((store?.products || []).map((p) => [p.id, p]));

  const queryVector = await embedQuery(query, signal);
  const queryNorm = Math.sqrt(queryVector.reduce((s, x) => s + x * x, 0));
  const tokens = queryTokens(query);

  const points = index.products.map((p) => {
    const sim = cosineSimilarity(queryVector, p.vector, queryNorm, p.norm);
    const full = byId.get(p.id);
    const haystack = normalizePersian(
      full ? productEmbeddingText(full) : String(p.name || ""),
    );
    const lexical = lexicalScore(tokens, haystack);
    const score = sim + LEXICAL_RERANK_BOOST * lexical;
    return {
      id: p.id,
      name: p.name,
      x: p.x,
      y: p.y,
      z: typeof p.z === "number" ? p.z : null,
      category: full?.category ?? null,
      sim: Number(sim.toFixed(4)),
      lexical: Number(lexical.toFixed(3)),
      score: Number(score.toFixed(4)),
      price: full?.price ?? null,
      stock: full?.stock ?? null,
    };
  });
  points.sort((a, b) => b.score - a.score || b.sim - a.sim);

  const matches = points
    .slice(0, DEFAULT_TOP_K)
    .filter(
      (p) =>
        p.sim >= STRONG_THRESHOLD ||
        (p.sim >= DEFAULT_THRESHOLD && p.lexical > 0),
    );

  const [qx, qy, qz] = projectQuery(queryVector, index);

  /** @type {import("./types.mjs").SemanticMap} */
  const map = {
    query,
    threshold: DEFAULT_THRESHOLD,
    strongThreshold: STRONG_THRESHOLD,
    lexicalBoost: LEXICAL_RERANK_BOOST,
    topK: DEFAULT_TOP_K,
    dim: index.dim,
    dims: index.components.length,
    varianceExplained: index.varianceExplained ?? 0,
    varianceExplained2d: index.varianceExplained2d ?? index.varianceExplained ?? 0,
    queryPoint: { x: qx, y: qy, z: qz ?? null },
    matchIds: matches.map((p) => p.id),
    points,
  };

  if (matches.length === 0) {
    /** @type {import("./types.mjs").SemanticPoint} */
    const nearest = points.reduce((a, b) => (b.sim > a.sim ? b : a));
    return {
      text: `هیچ محصولی با شباهت کافی برای «${query}» پیدا نشد (آستانه‌ی شباهت ${DEFAULT_THRESHOLD} است و برای تطبیق‌های مرزی شاهد کلیدواژه‌ای لازم است). نزدیک‌ترین محصول «${nearest.name}» با شباهت ${nearest.sim} رد شد. اگر این درخواست خارج از محصولات فروشگاه است (مثل دفع حشرات، خوراکی، خدمات، بلیط و…)، صریحاً به مشتری بگو فروشگاه چنین محصولی ندارد و هیچ محصول بی‌ربطی پیشنهاد نکن. فقط اگر درخواست واقعاً درباره‌ی محصولات فروشگاه است، list_products را با فیلتر مرتبط امتحان کن؛ دسته‌ها را یکی‌یکی نگرد.`,
      map,
    };
  }

  const lines = matches.map((p) => {
    const price =
      typeof p.price === "number"
        ? `${p.price.toLocaleString("fa-IR")} تومان`
        : "قیمت نامشخص";
    const stock =
      typeof p.stock === "number"
        ? p.stock > 0
          ? `${p.stock} عدد موجود`
          : "ناموجود"
        : "موجودی نامشخص";
    return `${p.name} — شباهت ${p.sim} — ${price} — ${stock}`;
  });

  return {
    text: `نتایج جست‌وجوی معنایی برای «${query}» (به‌ترتیب شباهت):\n${lines.join("\n")}`,
    map,
  };
}
