// ارزیابی عددی کیفیت بازیابی معنایی/ترکیبی روی یک مجموعه‌ی برچسب‌دار.
//   npm run eval:semantic
// نیازمند Ollama با مدل bge-m3 و data/embeddings.json است. خروجی Markdown
// برای فصل ارزیابی گزارش است.
import fs from "node:fs";
import path from "node:path";
import { semanticSearch } from "../lib/semantic.mjs";

const store = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "data", "store-data.json"), "utf-8"),
);
const nameById = new Map(store.products.map((p) => [p.id, p.name]));

// مجموعه‌ی برچسب‌دار: هر سؤال با محصولات مرتبطش (شناسه) و سه سؤال خارج از دامنه.
const R = {
  headphones: ["p01", "p02", "p22"],
  keyboards: ["p11", "p27"],
  laptops: ["p15", "p16"],
  powerAll: ["p06", "p07", "p08", "p23", "p24"],
  powerBanks: ["p06", "p07", "p24"],
  wearables: ["p13", "p14", "p29"],
  webcam: ["p20"],
  gaming: ["p11", "p16", "p19", "p22", "p28", "p35"],
  gamingHeadset: ["p22"],
  ultrabook: ["p15"],
  chair: ["p35"],
};

const QUERIES = [
  { q: "هدست", rel: R.headphones },
  { q: "صفحه‌کلید", rel: R.keyboards },
  { q: "رایانه‌ی همراه", rel: R.laptops },
  { q: "شارژر همراه", rel: R.powerAll },
  { q: "مچ‌بند هوشمند", rel: R.wearables },
  { q: "برای کلاس آنلاین چی لازم دارم؟", rel: R.webcam },
  { q: "می‌خوام قدم‌هام رو بشمارم", rel: R.wearables },
  { q: "گوشیم زود شارژ خالی می‌کنه", rel: R.powerAll },
  { q: "برای سفر چی ببرم؟", rel: R.powerBanks },
  { q: "چیزی برای ورزش", rel: R.wearables },
  { q: "هدفون بي سيم", rel: R.headphones },
  { q: "لپتاپ", rel: R.laptops },
  { q: "پاور بانک", rel: R.powerBanks },
  { q: "گيمينگ", rel: R.gaming },
  { q: "هدفون ارزون برای بازی", rel: R.gamingHeadset },
  { q: "لپ تاپ سبک برای دانشگاه", rel: R.ultrabook },
  { q: "پشتم موقع کار درد می‌گیره", rel: R.chair },
  { q: "کهکشان راه شیری", rel: [] },
  { q: "یخچال فریزر", rel: [] },
  { q: "آبمیوه‌گیری صنعتی", rel: [] },
];

const fmt = (n, d = 3) => n.toFixed(d);
const pct = (n) => `${(n * 100).toFixed(1)}٪`;

const rows = [];
let meta = null;

for (const { q, rel } of QUERIES) {
  const { map } = await semanticSearch(q);
  if (!meta) {
    meta = {
      threshold: map.threshold,
      strongThreshold: map.strongThreshold,
      lexicalBoost: map.lexicalBoost,
      topK: map.topK,
      dim: map.dim,
    };
  }
  const topK = map.points.slice(0, map.topK);
  const matched = map.matchIds;

  if (rel.length === 0) {
    rows.push({
      q,
      oos: true,
      rejected: matched.length === 0,
      closest: map.points[0],
      matchedNames: matched.map((id) => nameById.get(id)),
    });
    continue;
  }

  const relSet = new Set(rel);
  const rank = topK.findIndex((p) => relSet.has(p.id));
  const matchedRelevant = matched.filter((id) => relSet.has(id)).length;
  rows.push({
    q,
    oos: false,
    hit1: relSet.has(topK[0]?.id) ? 1 : 0,
    hit3: topK.slice(0, 3).some((p) => relSet.has(p.id)) ? 1 : 0,
    mrr: rank >= 0 ? 1 / (rank + 1) : 0,
    precision: matched.length ? matchedRelevant / matched.length : 0,
    recall: matchedRelevant / rel.length,
    top1: topK[0],
    matchedNames: matched.map((id) => nameById.get(id)),
    relNames: rel.map((id) => nameById.get(id)),
  });
}

const inScope = rows.filter((r) => !r.oos);
const oos = rows.filter((r) => r.oos);
const avg = (arr) => (arr.length ? arr.reduce((s, x) => s + x, 0) / arr.length : 0);

const summary = {
  inScopeCount: inScope.length,
  oosCount: oos.length,
  hit1: avg(inScope.map((r) => r.hit1)),
  hit3: avg(inScope.map((r) => r.hit3)),
  mrr: avg(inScope.map((r) => r.mrr)),
  precision: avg(inScope.map((r) => r.precision)),
  recall: avg(inScope.map((r) => r.recall)),
  oosRejected: oos.filter((r) => r.rejected).length,
};

const lines = [];
lines.push(
  `پارامترها: آستانه‌ی پایه ${meta.threshold}، آستانه‌ی قوی ${meta.strongThreshold}، تقویت کلیدواژه‌ای ${meta.lexicalBoost}، topK=${meta.topK}، ابعاد بردار ${meta.dim}`,
);
lines.push(`تعداد سؤال‌های داخل دامنه: ${summary.inScopeCount} — خارج از دامنه: ${summary.oosCount}`);
lines.push("");
lines.push("| معیار | مقدار |");
lines.push("|---|---|");
lines.push(`| Hit@1 | ${pct(summary.hit1)} |`);
lines.push(`| Hit@3 | ${pct(summary.hit3)} |`);
lines.push(`| MRR@5 | ${fmt(summary.mrr)} |`);
lines.push(`| Precision (نتایج پذیرفته‌شده) | ${pct(summary.precision)} |`);
lines.push(`| Recall (نتایج پذیرفته‌شده) | ${pct(summary.recall)} |`);
lines.push(`| رد درخواست‌های خارج از دامنه | ${summary.oosRejected}/${summary.oosCount} |`);
lines.push("");
lines.push("| سؤال | Hit@1 | Hit@3 | MRR@5 | Precision | Recall | محصول اول |");
lines.push("|---|---|---|---|---|---|---|");
for (const r of inScope) {
  lines.push(
    `| ${r.q} | ${r.hit1} | ${r.hit3} | ${fmt(r.mrr, 2)} | ${fmt(r.precision, 2)} | ${fmt(r.recall, 2)} | ${r.top1.name} |`,
  );
}
lines.push("");
lines.push("| سؤال خارج از دامنه | نتیجه | نزدیک‌ترین محصول (شباهت) |");
lines.push("|---|---|---|");
for (const r of oos) {
  lines.push(
    `| ${r.q} | ${r.rejected ? "رد شد ✓" : `پذیرفته شد ✗ (${r.matchedNames.join("، ")})`} | ${r.closest.name} (${fmt(r.closest.sim)}) |`,
  );
}

console.log(lines.join("\n"));
