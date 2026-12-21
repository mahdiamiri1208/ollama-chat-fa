import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startMockOllama } from "./helpers/mock-ollama.mjs";

const DATA_DIR = path.join(process.cwd(), "data");
const store = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "store-data.json"), "utf-8"));
const storeInfo = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "store-info.json"), "utf-8"));

const mock = await startMockOllama();
process.env.OLLAMA_BASE_URL = mock.url;
const { streamAssistant } = await import("../lib/chat.mjs");

test.after(() => mock.close());

const fa = (n) => n.toLocaleString("fa-IR");
const byRating = (list) => list.slice().sort((a, b) => b.average_rating - a.average_rating);
const firstCell = (line) => line.split(" — ")[0];

function formatListLine(p) {
  return `${p.name} — ${fa(p.price)} تومان — امتیاز ${p.average_rating}/۵ — موجودی: ${p.stock > 0 ? p.stock + " عدد" : "ناموجود"}`;
}

async function runEvents(userText) {
  mock.reset();
  const events = [];
  await streamAssistant({
    emit: (e) => events.push(e),
    messages: [{ role: "user", content: userText }],
    model: "gpt-oss:20b",
    think: false,
    signal: new AbortController().signal,
    lastUserText: userText,
  });
  return events;
}

async function callTool(name, args) {
  const spec = JSON.stringify([{ name, arguments: args }]);
  const events = await runEvents(`CALL_TOOLS:${spec}`);
  const finished = events.filter((e) => e.type === "tool" && e.status !== "running");
  assert.equal(finished.length, 1, "expected exactly one finished tool event");
  return finished[0];
}

test("list_products: category filter returns only that category, sorted by rating", async () => {
  const tool = await callTool("list_products", { category: "audio" });
  assert.equal(tool.status, "done");

  const expected = byRating(store.products.filter((p) => p.category === "audio"));
  const lines = tool.result.split("\n");
  assert.equal(lines.length, 7);
  assert.deepEqual(lines.map(firstCell), expected.map((p) => p.name));
  assert.equal(lines[0], formatListLine(expected[0]));
});

test("list_products: combines category, price range and min_stock", async () => {
  const args = { category: "computing", min_price: 1_000_000, max_price: 30_000_000, min_stock: 5 };
  const tool = await callTool("list_products", args);

  const expected = byRating(
    store.products.filter(
      (p) =>
        p.category === args.category &&
        p.price >= args.min_price &&
        p.price <= args.max_price &&
        p.stock >= args.min_stock,
    ),
  );
  assert.ok(expected.length >= 2, "oracle filter should keep the test meaningful");
  assert.deepEqual(tool.result.split("\n").map(firstCell), expected.map((p) => p.name));
});

test("list_products: min_stock 51 implements 'more than 50'", async () => {
  const tool = await callTool("list_products", { min_stock: 51 });
  const expected = byRating(store.products.filter((p) => p.stock >= 51));
  assert.equal(expected.length, 9);
  assert.deepEqual(tool.result.split("\n").map(firstCell), expected.map((p) => p.name));
});

test("list_products: price_asc and price_desc ordering", async () => {
  const computing = store.products.filter((p) => p.category === "computing");

  const asc = await callTool("list_products", { category: "computing", sort_by: "price_asc" });
  const expectedAsc = computing.slice().sort((a, b) => a.price - b.price);
  const ascLines = asc.result.split("\n");
  assert.deepEqual(ascLines.map(firstCell), expectedAsc.map((p) => p.name));
  assert.equal(ascLines[0].split(" — ")[1], `${fa(expectedAsc[0].price)} تومان`);

  const desc = await callTool("list_products", { category: "computing", sort_by: "price_desc" });
  const expectedDesc = computing.slice().sort((a, b) => b.price - a.price);
  assert.deepEqual(desc.result.split("\n").map(firstCell), expectedDesc.map((p) => p.name));
});

test("list_products: keyword search covers name/description/specs and normalizes Arabic letters", async () => {
  // «گيمينگ» با ی عربی و ک عربی نوشته شده تا normalizePersian هم تست شود.
  const tool = await callTool("list_products", { keyword: "گيمينگ" });

  const normalize = (s) =>
    s
      .replace(/ي/g, "ی")
      .replace(/ك/g, "ک")
      .replace(/[\u200c\u200f\u200e]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  const expected = byRating(
    store.products.filter((p) =>
      normalize(`${p.name} ${p.description || ""} ${Object.values(p.specs || {}).join(" ")}`).includes(
        normalize("گيمينگ"),
      ),
    ),
  );
  assert.equal(expected.length, 5);
  assert.deepEqual(tool.result.split("\n").map(firstCell), expected.map((p) => p.name));
});

test("list_products: reports an empty result clearly", async () => {
  const tool = await callTool("list_products", { category: "audio", min_price: 999_999_999 });
  assert.match(tool.result, /هیچ محصولی با این فیلترها پیدا نشد/);
});

test("list_products: caps at 15 results and reports the hidden count", async () => {
  const tool = await callTool("list_products", {});
  const lines = tool.result.split("\n");
  const expected = byRating(store.products).slice(0, 15);
  assert.equal(expected.length, 15);
  assert.deepEqual(lines.slice(0, 15).map(firstCell), expected.map((p) => p.name));
  assert.equal(lines[15], `(و ${store.products.length - 15} محصول دیگر که نشان داده نشد)`);
});

test("get_price_extremes: exact cheapest and most expensive products", async () => {
  const tool = await callTool("get_price_extremes", {});
  const prices = store.products.map((p) => p.price);
  const cheapest = store.products.filter((p) => p.price === Math.min(...prices));
  const mostExpensive = store.products.filter((p) => p.price === Math.max(...prices));
  const format = (list) => list.map((p) => `${p.name} — ${fa(p.price)} تومان`).join("؛ ");
  assert.equal(
    tool.result,
    `ارزان‌ترین: ${format(cheapest)}\nگران‌ترین: ${format(mostExpensive)}`,
  );
});

test("check_inventory: unique partial name returns exact price and stock", async () => {
  const tool = await callTool("check_inventory", { product_name: "هدفون آریا" });
  const product = store.products.find((p) => p.name.includes("آریا"));
  assert.ok(product);
  assert.equal(
    tool.result,
    `${product.name} — قیمت: ${fa(product.price)} تومان — موجودی: ${product.stock} عدد موجود است`,
  );
});

test("check_inventory: ambiguous partial name asks for a more precise name", async () => {
  const tool = await callTool("check_inventory", { product_name: "هدفون" });
  const headphones = store.products.filter((p) => p.name.includes("هدفون"));
  assert.ok(headphones.length > 1);
  assert.match(tool.result, /^چند محصول با این توضیحات پیدا شد، اسم دقیق‌تری لازم است:/);
  for (const p of headphones) {
    assert.ok(tool.result.includes(p.name), `expected ${p.name} among the options`);
  }
});

test("check_inventory: unknown product is rejected", async () => {
  const tool = await callTool("check_inventory", { product_name: "یخچال" });
  assert.match(tool.result, /همچین محصولی در فروشگاه ما وجود ندارد/);
});

test("get_shipping_info: reports configured shipping policy and city fees", async () => {
  const shipping = storeInfo.shipping;
  if (typeof shipping?.default_fee_toman !== "number") {
    const plain = await callTool("get_shipping_info", {});
    assert.match(plain.result, /هزینه ارسال برای این مقصد در اطلاعات فروشگاه ثبت نشده است/);
    const withCity = await callTool("get_shipping_info", { city: "تهران" });
    assert.match(withCity.result, /ثبت نشده است/);
    return;
  }

  const plain = await callTool("get_shipping_info", {});
  assert.ok(plain.result.includes(`هزینه ارسال: ${fa(shipping.default_fee_toman)} تومان`));
  if (typeof shipping.free_shipping_minimum_toman === "number") {
    assert.ok(plain.result.includes(`بالای ${fa(shipping.free_shipping_minimum_toman)} تومان رایگان است`));
  }
  if (shipping.delivery_days) {
    assert.ok(plain.result.includes(`زمان تقریبی تحویل: ${shipping.delivery_days}`));
  }

  const city = Object.keys(shipping.city_fees || {})[0];
  if (city) {
    const withCity = await callTool("get_shipping_info", { city });
    assert.ok(
      withCity.result.includes(`هزینه ارسال به ${city}: ${fa(shipping.city_fees[city])} تومان`),
    );
  }

  const unknownCity = await callTool("get_shipping_info", { city: "قزوین" });
  assert.ok(
    unknownCity.result.includes(`هزینه ارسال به قزوین: ${fa(shipping.default_fee_toman)} تومان`),
  );
});

test("get_product_reviews: returns average, distribution, product details and all reviews", async () => {
  const product = store.products.find((p) => p.name.includes("آریا"));
  const tool = await callTool("get_product_reviews", { product_name: "هدفون آریا" });
  assert.equal(tool.status, "done");

  assert.ok(tool.result.includes(product.name));
  assert.ok(tool.result.includes(`میانگین امتیاز ${product.average_rating}/۵`));
  assert.ok(tool.result.includes(`تعداد نظرات: ${product.review_count}`));
  assert.ok(tool.result.includes(`توضیح محصول: ${product.description}`));

  for (const star of [5, 4, 3, 2, 1]) {
    const count = product.reviews.filter((r) => r.rating === star).length;
    assert.ok(
      tool.result.includes(`${fa(star)} ستاره: ${fa(count)}`),
      `missing rating distribution for ${star} stars`,
    );
  }

  assert.ok(tool.result.includes(`همه‌ی نظرات (${fa(product.reviews.length)} نظر`));
  for (const review of product.reviews) {
    assert.ok(tool.result.includes(`${review.author} (`), `missing review by ${review.author}`);
    assert.ok(
      tool.result.includes(review.text.replace(/\s+/g, " ").trim()),
      `full review text by ${review.author} should be included`,
    );
  }

  const ambiguous = await callTool("get_product_reviews", { product_name: "هدفون" });
  assert.match(ambiguous.result, /چند محصول با این توضیحات پیدا شد/);

  const missing = await callTool("get_product_reviews", { product_name: "یخچال" });
  assert.match(missing.result, /همچین محصولی در فروشگاه ما وجود ندارد/);
});

test("get_product_reviews: includes fit evidence from older reviews, not only the latest four", async () => {
  const product = store.products.find((p) => p.id === "p03");
  const tool = await callTool("get_product_reviews", { product_name: "ایرباد نبولا" });
  assert.equal(tool.status, "done");
  assert.ok(tool.result.includes("روی گوش خیلی راحته"));
  assert.ok(tool.result.includes("روی گوش برام اذیت‌کننده‌ست"));
  assert.ok(tool.result.includes(`مقاومت: ${product.specs["مقاومت"]}`));
});

test("tools schema offered to Ollama stays in sync with store categories", async () => {
  await callTool("get_price_extremes", {});
  const body = mock.stats.chatBodies[0];

  assert.equal(body.stream, true);
  assert.equal(body.model, "gpt-oss:20b");
  assert.equal(body.think, false);
  assert.equal(body.messages[0].role, "system");

  const names = body.tools.map((t) => t.function.name).sort();
  assert.deepEqual(names, [
    "check_inventory",
    "confirm_order",
    "get_price_extremes",
    "get_product_reviews",
    "get_shipping_info",
    "list_products",
    "prepare_order",
    "search_products_semantic",
  ]);

  const listTool = body.tools.find((t) => t.function.name === "list_products");
  const categories = [...new Set(store.products.map((p) => p.category).filter(Boolean))];
  assert.deepEqual(listTool.function.parameters.properties.category.enum, categories);
});

test("multiple tool calls in one turn are executed and returned with matching ids", async () => {
  const spec = JSON.stringify([
    { name: "get_price_extremes", arguments: {} },
    { name: "list_products", arguments: { min_stock: 51 } },
  ]);
  const events = await runEvents(`CALL_TOOLS:${spec}`);

  const finished = events.filter((e) => e.type === "tool" && e.status !== "running");
  assert.deepEqual(finished.map((t) => t.name), ["get_price_extremes", "list_products"]);
  assert.equal(mock.stats.chats, 2);

  const followUp = mock.stats.chatBodies[1].messages;
  const assistant = followUp.find((m) => m.role === "assistant" && m.tool_calls);
  assert.deepEqual(assistant.tool_calls.map((c) => c.id), ["call_0", "call_1"]);

  const toolMessages = followUp.filter((m) => m.role === "tool");
  assert.deepEqual(toolMessages.map((m) => m.tool_call_id), ["call_0", "call_1"]);
  assert.equal(toolMessages[0].content, finished[0].result);
  assert.equal(toolMessages[1].content, finished[1].result);
});

const ORDER_CODE_RE = /کد تأیید: ([A-Z2-9]{5})/;

function toolTurnScript(name, args, finalContent = "انجام شد.") {
  return [
    [
      {
        model: "gpt-oss:20b",
        message: {
          role: "assistant",
          content: "",
          tool_calls: [{ id: "call_s", function: { name, arguments: args } }],
        },
        done: false,
      },
      {
        model: "gpt-oss:20b",
        message: { role: "assistant", content: "" },
        done: true,
        eval_count: 5,
        eval_duration: 0.5e9,
        total_duration: 1e9,
      },
    ],
    [
      { model: "gpt-oss:20b", message: { role: "assistant", content: finalContent }, done: false },
      {
        model: "gpt-oss:20b",
        message: { role: "assistant", content: "" },
        done: true,
        eval_count: 5,
        eval_duration: 0.5e9,
        total_duration: 1e9,
      },
    ],
  ];
}

async function scriptedRun(userText, script) {
  mock.reset();
  mock.setScript(script);
  const events = [];
  await streamAssistant({
    emit: (e) => events.push(e),
    messages: [{ role: "user", content: userText }],
    model: "gpt-oss:20b",
    think: false,
    signal: new AbortController().signal,
    lastUserText: userText,
  });
  const finished = events.filter((e) => e.type === "tool" && e.status !== "running");
  assert.equal(finished.length, 1, "expected exactly one finished tool event");
  return finished[0];
}

test("prepare_order: creates a pending order with a confirmation code and correct total", async () => {
  const product = store.products.find((p) => p.name.includes("آریا"));
  const tool = await callTool("prepare_order", { product_name: "هدفون آریا", quantity: 2 });

  assert.equal(tool.status, "done");
  assert.match(tool.result, /سفارش در انتظار تأیید ساخته شد/);
  const code = tool.result.match(ORDER_CODE_RE);
  assert.ok(code, `expected a confirmation code in: ${tool.result}`);
  assert.ok(tool.result.includes(`محصول: ${product.name}`));
  assert.ok(tool.result.includes("تعداد: ۲ عدد"));
  assert.ok(tool.result.includes(`قیمت واحد: ${fa(product.price)} تومان`));
  assert.ok(tool.result.includes(`مبلغ کل: ${fa(product.price * 2)} تومان`));
  assert.match(tool.result, /پیام بعدی/);
});

test("prepare_order: validates quantity, stock and ambiguous product names", async () => {
  const zero = await callTool("prepare_order", { product_name: "هدفون آریا", quantity: 0 });
  assert.match(zero.result, /تعداد سفارش باید عدد صحیح بین ۱ تا ۱۰۰۰ باشد/);

  const huge = await callTool("prepare_order", { product_name: "هدفون آریا", quantity: 500 });
  const product = store.products.find((p) => p.name.includes("آریا"));
  assert.match(huge.result, /موجودی کافی نیست/);
  assert.ok(huge.result.includes(`${product.stock} عدد موجود است`));

  const ambiguous = await callTool("prepare_order", { product_name: "هدفون" });
  assert.match(ambiguous.result, /چند محصول با این توضیحات پیدا شد/);

  const missing = await callTool("prepare_order", { product_name: "یخچال" });
  assert.match(missing.result, /همچین محصولی در فروشگاه ما وجود ندارد/);
});

test("confirm_order: only succeeds when the user's own message contains the code", async () => {
  const product = store.products.find((p) => p.name.includes("آریا"));
  const prepared = await callTool("prepare_order", { product_name: "هدفون آریا" });
  const code = prepared.result.match(ORDER_CODE_RE)[1];

  // مدل تلاش می‌کند بدون فرستادن کد از طرف کاربر سفارش را تأیید کند.
  const rejected = await scriptedRun(
    "لطفاً سفارشم رو ثبت کن",
    toolTurnScript("confirm_order", { order_id: code }),
  );
  assert.match(rejected.result, /تأیید سفارش رد شد/);
  assert.match(rejected.result, /پیام خود کاربر/);

  // کاربر خودش کد را می‌فرستد؛ همان سفارش در انتظار باقی مانده و حالا تأیید می‌شود.
  const accepted = await scriptedRun(
    `تأیید ${code}`,
    toolTurnScript("confirm_order", { order_id: code }),
  );
  assert.match(accepted.result, /^سفارش تأیید شد\./);
  assert.ok(accepted.result.includes(`کد سفارش: ${code}`));
  assert.ok(accepted.result.includes(`محصول: ${product.name}`));
  assert.ok(accepted.result.includes(`مبلغ کل: ${fa(product.price)} تومان`));

  // تأیید دوباره‌ی همان کد باید رد شود.
  const again = await scriptedRun(
    `تأیید ${code}`,
    toolTurnScript("confirm_order", { order_id: code }),
  );
  assert.match(again.result, /در انتظار تأیید نیست یا منقضی شده است/);
});

test("confirm_order: rejects missing and unknown codes", async () => {
  const missing = await scriptedRun("تأیید", toolTurnScript("confirm_order", {}));
  assert.match(missing.result, /کد سفارش مشخص نشده است/);

  const unknown = await scriptedRun(
    "تأیید ZZZZZ",
    toolTurnScript("confirm_order", { order_id: "ZZZZZ" }),
  );
  assert.match(unknown.result, /در انتظار تأیید نیست یا منقضی شده است/);
});

test("list_products: keyword search tolerates Persian typos and spelling variants", async () => {
  const tool = await callTool("list_products", { category: "audio", keyword: "آیرپد" });
  assert.equal(tool.status, "done");
  const lines = tool.result.split("\n");
  assert.equal(lines.length, 1, `expected only the earbud, got: ${tool.result}`);
  assert.match(lines[0], /ایرباد بی‌سیم نبولا میکرو/);

  const unrelated = await callTool("list_products", { keyword: "یخچال" });
  assert.match(unrelated.result, /هیچ محصولی با این فیلترها پیدا نشد/);
});

test("Persian matching helpers normalize letters and match general typos", async () => {
  const {
    normalizePersian,
    tokenizePersian,
    fuzzyTokenMatch,
    keywordMatchesHaystack,
  } = await import("../lib/product-text.mjs");

  assert.equal(normalizePersian("آيـرپَد"), normalizePersian("ایرپد"));
  assert.equal(normalizePersian("كَيفِيَّت"), normalizePersian("کیفیت"));
  assert.deepEqual(tokenizePersian("هدفون‌های بی‌سیم"), ["هدفون", "های", "بی", "سیم"]);

  assert.equal(fuzzyTokenMatch("ایرپد", "ایرباد"), true);
  assert.equal(fuzzyTokenMatch("نیوفته", "نیفتد"), true);
  assert.equal(fuzzyTokenMatch("ماوس", "لپتاپ"), false);

  assert.equal(
    keywordMatchesHaystack("آیرپد", tokenizePersian("ایرباد بی‌سیم نبولا میکرو")),
    true,
  );
  assert.equal(
    keywordMatchesHaystack("یخچال", tokenizePersian("پایه خنک‌کننده لپ‌تاپ")),
    false,
  );
});

test("system prompt and reviews tool require evidence for fit/comfort and preserve product type", async () => {
  const { SYSTEM_PROMPT, STATIC_TOOLS } = await import("../lib/tools.mjs");
  assert.match(SYSTEM_PROMPT, /colloquial or misspelled Persian/);
  assert.match(SYSTEM_PROMPT, /never substitute a different form factor/);
  assert.match(SYSTEM_PROMPT, /slipping or falling out of the ear/);
  assert.match(SYSTEM_PROMPT, /Never invent store policies/);

  const reviewsTool = STATIC_TOOLS.find((t) => t.function.name === "get_product_reviews");
  assert.match(reviewsTool.function.description, /ALWAYS call this before answering/);
});
