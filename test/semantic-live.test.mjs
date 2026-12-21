// تست کیفیت جست‌وجوی معنایی و آستانه‌های ترکیبی روی Ollama واقعی (مدل bge-m3).
//   npm run test:semantic
// اگر Ollama در دسترس نباشد یا data/embeddings.json ساخته نشده باشد، همه‌ی
// تست‌ها به‌صورت skip گزارش می‌شوند.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { OLLAMA_BASE_URL } from "../lib/ollama.mjs";
import { semanticSearch } from "../lib/semantic.mjs";

let skipReason = null;
if (!fs.existsSync(path.join(process.cwd(), "data", "embeddings.json"))) {
  skipReason = "data/embeddings.json پیدا نشد؛ ابتدا npm run embed را اجرا کنید.";
} else {
  try {
    const res = await fetch(`${OLLAMA_BASE_URL}/api/tags`, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) skipReason = `Ollama با کد ${res.status} پاسخ داد.`;
  } catch {
    skipReason = `Ollama در ${OLLAMA_BASE_URL} در دسترس نیست.`;
  }
}
if (skipReason) console.log(`تست‌های معنایی skip شدند: ${skipReason}`);

const live = skipReason ? { skip: skipReason } : {};

async function search(query) {
  const { map, text } = await semanticSearch(query);
  const byId = new Map(map.points.map((p) => [p.id, p]));
  const matched = map.matchIds.map((id) => byId.get(id));
  return {
    map,
    text,
    matched,
    names: matched.map((p) => p.name),
    top: map.points.slice(0, 5).map((p) => p.name),
  };
}

test("map metadata, hybrid ordering and acceptance rules", live, async () => {
  const { map, text, matched } = await search("هدست");

  assert.equal(map.query, "هدست");
  assert.equal(map.threshold, 0.45);
  assert.equal(map.strongThreshold, 0.49);
  assert.equal(map.lexicalBoost, 0.02);
  assert.equal(map.topK, 5);
  assert.equal(map.points.length, 35);
  assert.equal(map.dim, 1024);
  assert.ok(map.matchIds.length > 0 && map.matchIds.length <= map.topK);

  const accepted = (p) =>
    p.sim >= map.strongThreshold || (p.sim >= map.threshold && p.lexical > 0);
  for (const p of matched) {
    assert.ok(
      accepted(p),
      `${p.name} (sim=${p.sim}, lex=${p.lexical}) must be accepted via strong similarity or lexical evidence`,
    );
  }
  for (let i = 1; i < map.points.length; i++) {
    assert.ok(
      map.points[i - 1].score >= map.points[i].score,
      "points must be sorted by hybrid score",
    );
  }
  assert.deepEqual(
    map.matchIds,
    map.points.slice(0, map.topK).filter(accepted).map((p) => p.id),
    "matchIds should be accepted candidates in ranked order",
  );
  assert.equal(typeof map.queryPoint.x, "number");
  assert.equal(typeof map.queryPoint.y, "number");
  assert.match(text, /نتایج جست‌وجوی معنایی/);
});

const CASES = [
  {
    q: "هدست",
    expect: (r) => {
      assert.ok(
        r.top.slice(0, 2).some((n) => n.includes("هدفون")),
        `top2 should include a headphone, got: ${r.top.slice(0, 2).join(" | ")}`,
      );
    },
  },
  {
    q: "صفحه‌کلید",
    expect: (r) => {
      assert.ok(r.top[0].includes("صفحه‌کلید"), `top1: ${r.top[0]}`);
      assert.ok(r.names.some((n) => n.includes("کیبورد")), `matches: ${r.names.join(" | ")}`);
    },
  },
  {
    q: "رایانه‌ی همراه",
    expect: (r) => {
      assert.ok(
        r.top.slice(0, 3).some((n) => n.includes("لپ‌تاپ")),
        `top3 should include a laptop, got: ${r.top.slice(0, 3).join(" | ")}`,
      );
    },
  },
  {
    q: "شارژر همراه",
    expect: (r) => {
      assert.ok(r.names.some((n) => n.includes("شارژر")), `matches: ${r.names.join(" | ")}`);
    },
  },
  {
    q: "مچ‌بند هوشمند",
    expect: (r) => {
      assert.ok(r.names.some((n) => n.includes("ساعت هوشمند")), `matches: ${r.names.join(" | ")}`);
      assert.ok(r.names.some((n) => n.includes("دستبند")), `matches: ${r.names.join(" | ")}`);
    },
  },
  {
    q: "برای کلاس آنلاین چی لازم دارم؟",
    expect: (r) => {
      assert.ok(r.names.some((n) => n.includes("وبکم")), `matches: ${r.names.join(" | ")}`);
    },
  },
  {
    q: "می‌خوام قدم‌هام رو بشمارم",
    expect: (r) => {
      assert.match(r.top[0], /دستبند|ساعت/, `top1: ${r.top[0]}`);
    },
  },
  {
    q: "گوشیم زود شارژ خالی می‌کنه",
    expect: (r) => {
      assert.ok(r.names.some((n) => n.includes("شارژر")), `matches: ${r.names.join(" | ")}`);
      assert.ok(r.names.some((n) => n.includes("پاوربانک")), `matches: ${r.names.join(" | ")}`);
    },
  },
  {
    q: "برای سفر چی ببرم؟",
    expect: (r) => {
      assert.ok(r.names.some((n) => n.includes("پاوربانک")), `matches: ${r.names.join(" | ")}`);
    },
  },
  {
    q: "یه چیز باحال برای هدیه",
    expect: (r) => {
      assert.ok(r.matched.length > 0, "expected at least one gift suggestion above threshold");
    },
  },
  {
    q: "چیزی برای ورزش",
    expect: (r) => {
      assert.ok(r.top[0].includes("ورزشی"), `top1: ${r.top[0]}`);
    },
  },
  {
    q: "لوازم جانبی گوشی",
    expect: (r) => {
      assert.ok(
        r.names.some((n) => n.includes("هدفون") || n.includes("ایرباد") || n.includes("شارژر")),
        `matches: ${r.names.join(" | ")}`,
      );
    },
  },
  {
    q: "هدفون بي سيم",
    expect: (r) => {
      assert.ok(r.top[0].includes("هدفون") && r.top[0].includes("آریا"), `top1: ${r.top[0]}`);
    },
  },
  {
    q: "لپتاپ",
    expect: (r) => {
      const laptops = r.names.filter((n) => n.includes("لپ‌تاپ"));
      assert.ok(laptops.length >= 2, `expected both laptops in matches, got: ${r.names.join(" | ")}`);
    },
  },
  {
    q: "پاور بانک",
    expect: (r) => {
      assert.ok(r.top[0].includes("پاوربانک"), `top1: ${r.top[0]}`);
      const powerBanks = r.names.filter((n) => n.includes("پاوربانک"));
      assert.ok(powerBanks.length >= 2, `matches: ${r.names.join(" | ")}`);
    },
  },
  {
    q: "گيمينگ",
    expect: (r) => {
      const gaming = r.names.filter((n) => n.includes("گیمینگ"));
      assert.ok(gaming.length >= 3, `expected gaming products, got: ${r.names.join(" | ")}`);
    },
  },
  {
    q: "هدفون ارزون برای بازی",
    expect: (r) => {
      assert.ok(r.top[0].includes("هدفون") && r.top[0].includes("گیمینگ"), `top1: ${r.top[0]}`);
    },
  },
  {
    q: "لپ تاپ سبک برای دانشگاه",
    expect: (r) => {
      assert.ok(r.top[0].includes("لپ‌تاپ"), `top1: ${r.top[0]}`);
    },
  },
  {
    q: "سفالگری سنتی اصفهان",
    expect: (r) => {
      assert.equal(r.matched.length, 0, `matched: ${r.names.join(" | ")}`);
      assert.match(r.text, /هیچ محصولی با شباهت کافی/);
    },
  },
  {
    q: "بلیط هواپیما",
    expect: (r) => {
      assert.equal(r.matched.length, 0, `matched: ${r.names.join(" | ")}`);
    },
  },
];

for (const { q, expect } of CASES) {
  test(`semantic quality: «${q}»`, live, async () => {
    expect(await search(q));
  });
}

test("hybrid gate: «پشتم موقع کار درد می‌گیره» accepts the chair with lexical evidence", live, async () => {
  const r = await search("پشتم موقع کار درد می‌گیره");
  const chair = r.matched.find((p) => p.name.includes("صندلی"));
  assert.ok(chair, `matches: ${r.names.join(" | ")}`);
  assert.ok(chair.lexical > 0, "chair should be accepted via lexical evidence");
  assert.ok(chair.sim >= 0.45 && chair.sim < 0.49, `chair sim=${chair.sim}`);
});

test("typo tolerance: «آیرپد» and «آیرپد فیت» are corrected via catalog vocabulary", live, async () => {
  const plain = await search("آیرپد");
  assert.equal(plain.map.correctedQuery, "ایرباد");
  assert.equal(plain.map.matchIds[0], "p03", `matches: ${plain.names.join(" | ")}`);

  const fit = await search("آیرپد فیت");
  assert.equal(fit.map.correctedQuery, "ایرباد فیت");
  assert.equal(fit.matched[0]?.id, "p03", `matches: ${fit.names.join(" | ")}`);
});

test("colloquial Persian: «ایرباد که از گوشم نیوفته» ranks the earbud first", live, async () => {
  const r = await search("ایرباد که از گوشم نیوفته");
  assert.equal(r.map.matchIds[0], "p03", `matches: ${r.names.join(" | ")}`);
  assert.ok(r.matched[0].name.includes("ایرباد"));
});

test("hybrid gate: «یخچال فریزر» rejects the borderline cooling-pad match", live, async () => {
  const r = await search("یخچال فریزر");
  assert.equal(r.matched.length, 0, `matched: ${r.names.join(" | ")}`);
  assert.equal(r.map.correctedQuery, undefined);
  const top = r.map.points[0];
  assert.ok(top.name.includes("خنک‌کننده"), `top point: ${top.name}`);
  assert.ok(top.sim >= 0.45 && top.sim < 0.49, `top sim=${top.sim}`);
  assert.equal(top.lexical, 0);
});
