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

test("get_shipping_info: never invents unconfigured shipping data", async () => {
  const shipping = storeInfo.shipping;
  if (typeof shipping?.default_fee_toman !== "number") {
    const plain = await callTool("get_shipping_info", {});
    assert.match(plain.result, /هزینه ارسال برای این مقصد در اطلاعات فروشگاه ثبت نشده است/);
    const withCity = await callTool("get_shipping_info", { city: "تهران" });
    assert.match(withCity.result, /ثبت نشده است/);
  } else {
    const tool = await callTool("get_shipping_info", {});
    assert.ok(tool.result.includes(`${fa(shipping.default_fee_toman)} تومان`));
  }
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
    "get_price_extremes",
    "get_shipping_info",
    "list_products",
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
