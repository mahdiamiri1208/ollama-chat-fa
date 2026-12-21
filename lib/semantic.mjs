import fs from "node:fs";
import path from "node:path";
import { embedTexts } from "./ollama.mjs";
import { loadStoreData } from "./store.mjs";

const DATA_DIR = path.join(process.cwd(), "data");
const INDEX_PATH = path.join(DATA_DIR, "embeddings.json");

const DEFAULT_TOP_K = 5;
const DEFAULT_THRESHOLD = 0.45;

let cache = { mtimeMs: 0, index: null };

// بردار سؤال‌های تکراری (مثل regenerate یا تکرار همان عبارت ابزار) دوباره ساخته نشود.
const EMBED_CACHE_LIMIT = 32;
const embedCache = new Map();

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

function loadIndex() {
  let stat;
  try {
    stat = fs.statSync(INDEX_PATH);
  } catch {
    return null;
  }
  if (!cache.index || cache.mtimeMs !== stat.mtimeMs) {
    const index = JSON.parse(fs.readFileSync(INDEX_PATH, "utf-8"));
    for (const p of index.products) {
      p.norm = Math.sqrt(p.vector.reduce((s, x) => s + x * x, 0));
    }
    cache = { mtimeMs: stat.mtimeMs, index };
  }
  return cache.index;
}

export function cosineSimilarity(a, b, normA, normB) {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  const na = normA ?? Math.sqrt(a.reduce((s, x) => s + x * x, 0));
  const nb = normB ?? Math.sqrt(b.reduce((s, x) => s + x * x, 0));
  if (na === 0 || nb === 0) return 0;
  return dot / (na * nb);
}

function projectQuery(vector, index) {
  const centered = vector.map((x, j) => x - index.mean[j]);
  // components تا سه مؤلفه دارند؛ اگر ایندکس قدیمی باشد فقط دو مقدار برمی‌گردد.
  return index.components.map((u) =>
    Number(centered.reduce((s, x, j) => s + x * u[j], 0).toFixed(4)),
  );
}

// خروجی: { text, map } — text برای مدل، map برای نقشه‌ی رابط کاربری.
export async function semanticSearch(query, { signal } = {}) {
  const index = loadIndex();
  if (!index) {
    return {
      text: "خطا: فایل بردارها (data/embeddings.json) ساخته نشده است. ابتدا دستور npm run embed اجرا شود.",
    };
  }

  // قیمت/موجودی فقط برای متن نتیجه است؛ بدون آن هم جست‌وجو کار می‌کند.
  const store = loadStoreData();
  const byId = new Map((store?.products || []).map((p) => [p.id, p]));

  const queryVector = await embedQuery(query, signal);
  const queryNorm = Math.sqrt(queryVector.reduce((s, x) => s + x * x, 0));

  const points = index.products.map((p) => {
    const sim = cosineSimilarity(queryVector, p.vector, queryNorm, p.norm);
    const full = byId.get(p.id);
    return {
      id: p.id,
      name: p.name,
      x: p.x,
      y: p.y,
      z: typeof p.z === "number" ? p.z : null,
      category: full?.category ?? null,
      sim: Number(sim.toFixed(4)),
      price: full?.price ?? null,
      stock: full?.stock ?? null,
    };
  });
  points.sort((a, b) => b.sim - a.sim);

  const matches = points
    .filter((p) => p.sim >= DEFAULT_THRESHOLD)
    .slice(0, DEFAULT_TOP_K);

  const [qx, qy, qz] = projectQuery(queryVector, index);

  const map = {
    query,
    threshold: DEFAULT_THRESHOLD,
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
    const nearest = points[0];
    return {
      text: `هیچ محصولی با شباهت بالای ${DEFAULT_THRESHOLD} برای «${query}» پیدا نشد. نزدیک‌ترین محصول «${nearest.name}» با شباهت ${nearest.sim} است که زیر آستانه و بی‌ربط محسوب می‌شود. اگر این درخواست خارج از محصولات فروشگاه است (مثل دفع حشرات، خوراکی، خدمات، بلیط و…)، صریحاً به مشتری بگو فروشگاه چنین محصولی ندارد و هیچ محصول بی‌ربطی پیشنهاد نکن. فقط اگر درخواست واقعاً درباره‌ی محصولات فروشگاه است، list_products را با فیلتر مرتبط امتحان کن؛ دسته‌ها را یکی‌یکی نگرد.`,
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