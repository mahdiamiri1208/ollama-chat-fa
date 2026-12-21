import fs from "node:fs";
import path from "node:path";
import { embedTexts } from "./ollama.mjs";
import { loadStoreData } from "./store.mjs";
import {
  CATEGORY_FA,
  fuzzyTokenMatch,
  productEmbeddingText,
  tokenMatchesHaystack,
  tokenSimilarity,
  tokenVariants,
  tokenizePersian,
} from "./product-text.mjs";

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
/**
 * @param {string} query
 * @returns {string[]}
 */
function queryTokens(query) {
  return tokenizePersian(query).filter(
    (token) => token.length >= 2 && !STOPWORDS.has(token),
  );
}

// حداقل شباهت برای اصلاح خودکار واژه‌ی غلط‌نوشته با نزدیک‌ترین واژه‌ی کاتالوگ.
const CORRECTION_MIN_SIMILARITY = 0.62;

/**
 * @param {string[]} tokens
 * @param {string[]} haystackTokens
 * @returns {number}
 */
function lexicalScore(tokens, haystackTokens) {
  if (tokens.length === 0) return 0;
  let matched = 0;
  for (const token of tokens) {
    const variants = tokenVariants(token);
    if (variants.some((variant) => tokenMatchesHaystack(variant, haystackTokens))) {
      matched++;
    }
  }
  return matched / tokens.length;
}

/**
 * واژگان کاتالوگ برای اصلاح غلط املایی کوئری؛ توکن‌های نام محصول اول اضافه
 * می‌شوند تا در امتیاز مساوی ترجیح داده شوند.
 * @param {import("./types.mjs").StoreData | null} store
 * @returns {string[]}
 */
function buildVocabulary(store) {
  const tokens = new Set();
  const products = store?.products || [];
  for (const product of products) {
    for (const token of tokenizePersian(product.name)) {
      if (token.length >= 3) tokens.add(token);
    }
  }
  for (const product of products) {
    const text = [
      CATEGORY_FA[product.category] || "",
      product.description || "",
      Object.entries(product.specs || {})
        .map(([key, value]) => `${key} ${value}`)
        .join(" "),
    ].join(" ");
    for (const token of tokenizePersian(text)) {
      if (token.length >= 3) tokens.add(token);
    }
  }
  return [...tokens];
}

/**
 * واژه‌های خارج از واژگان کاتالوگ را با تطبیق فازی به نزدیک‌ترین واژه‌ی
 * کاتالوگ اصلاح می‌کند؛ اگر هیچ واژه‌ای اصلاح نشد null برمی‌گرداند.
 * @param {string[]} tokens
 * @param {string[]} vocabulary
 * @returns {string[] | null}
 */
function correctQueryTokens(tokens, vocabulary) {
  const vocabSet = new Set(vocabulary);
  let changed = false;

  const corrected = tokens.map((token) => {
    if (vocabSet.has(token)) return token;
    if (tokenVariants(token).some((variant) => vocabSet.has(variant))) return token;
    if (token.length < 4) return token;

    /** @type {string | null} */
    let best = null;
    let bestScore = 0;
    for (const candidate of vocabulary) {
      if (candidate.length < 4) continue;
      if (Math.abs(candidate.length - token.length) > 2) continue;
      if (!fuzzyTokenMatch(token, candidate)) continue;
      const score = tokenSimilarity(token, candidate);
      if (score > bestScore) {
        best = candidate;
        bestScore = score;
      }
    }

    if (best && bestScore >= CORRECTION_MIN_SIMILARITY) {
      changed = true;
      return best;
    }
    return token;
  });

  return changed ? corrected : null;
}

/**
 * امتیازدهی همه‌ی محصولات برای یک بردار کوئری و مرتب‌سازی/پذیرش نتایج.
 * @param {{
 *   index: import("./types.mjs").EmbeddingIndex,
 *   byId: Map<string, import("./types.mjs").Product>,
 *   haystacks: Map<string, string[]>,
 *   queryVector: number[],
 *   tokens: string[],
 * }} params
 */
function evaluateSearch({ index, byId, haystacks, queryVector, tokens }) {
  const queryNorm = Math.sqrt(queryVector.reduce((s, x) => s + x * x, 0));

  const points = index.products.map((p) => {
    const sim = cosineSimilarity(queryVector, p.vector, queryNorm, p.norm);
    const full = byId.get(p.id);
    const haystackTokens = haystacks.get(p.id) || [];
    const lexical = lexicalScore(tokens, haystackTokens);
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

  return { points, matches };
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
  /** @type {Map<string, string[]>} */
  const haystacks = new Map();
  for (const p of index.products) {
    const full = byId.get(p.id);
    haystacks.set(
      p.id,
      tokenizePersian(full ? productEmbeddingText(full) : String(p.name || "")),
    );
  }

  let tokens = queryTokens(query);
  let queryVector = await embedQuery(query, signal);
  let result = evaluateSearch({ index, byId, haystacks, queryVector, tokens });
  /** @type {string | null} */
  let correctedQuery = null;

  // اگر نتیجه‌ای پیدا نشد، ممکن است کوئری غلط املایی یا فاصله‌گذاری محاوره‌ای
  // داشته باشد؛ یک بار با اصلاح فازی واژه‌ها روی واژگان کاتالوگ دوباره تلاش کن.
  if (result.matches.length === 0 && tokens.length > 0) {
    const correctedTokens = correctQueryTokens(tokens, buildVocabulary(store));
    if (correctedTokens) {
      const candidateQuery = correctedTokens.join(" ");
      const candidateVector = await embedQuery(candidateQuery, signal);
      const retry = evaluateSearch({
        index,
        byId,
        haystacks,
        queryVector: candidateVector,
        tokens: correctedTokens,
      });
      if (retry.matches.length > 0) {
        tokens = correctedTokens;
        queryVector = candidateVector;
        result = retry;
        correctedQuery = candidateQuery;
      }
    }
  }

  const { points, matches } = result;
  const [qx, qy, qz] = projectQuery(queryVector, index);

  /** @type {import("./types.mjs").SemanticMap} */
  const map = {
    query,
    ...(correctedQuery ? { correctedQuery } : {}),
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

  const correctionNote = correctedQuery
    ? ` (پس از اصلاح املایی به «${correctedQuery}»)`
    : "";

  return {
    text: `نتایج جست‌وجوی معنایی برای «${query}»${correctionNote} (به‌ترتیب شباهت):\n${lines.join("\n")}`,
    map,
  };
}
