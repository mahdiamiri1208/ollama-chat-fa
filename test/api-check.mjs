// تست یکپارچه‌ی API: یک سؤال به /api/chat می‌فرستد و خلاصه‌ی رویدادهای
// استریم (thinking/content/tool/map/stats) را چاپ می‌کند. سرور dev باید در
// حال اجرا باشد:
//   node test/api-check.mjs "سؤال شما"
const question = process.argv[2] || "برای بازی و گیمینگ چی پیشنهاد می‌کنی؟";

const startedAt = Date.now();
const res = await fetch("http://localhost:3000/api/chat", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    messages: [{ role: "user", content: question }],
    model: "gpt-oss:20b",
    think: false,
  }),
});

console.log("STATUS:", res.status);
console.log("CONTENT-TYPE:", res.headers.get("content-type"));

const contentType = res.headers.get("content-type") || "";

if (contentType.includes("application/json")) {
  const j = await res.json();
  console.log("CONTENT:", (j.content || j.error || "").slice(0, 500));
  console.log("TOOLS:", (j.toolLog || []).map((t) => t.name).join(", ") || "—");
  const withMap = (j.toolLog || []).find((t) => t.map);
  const map = withMap ? withMap.map : j.questionMap;
  console.log("MAP:", map ? map.query : "NO MAP");
} else {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let events = 0;
  let content = "";
  let thinking = "";
  let error = "";
  let map = null;
  let stats = null;
  let firstContentAt = null;
  const tools = [];

  const consume = (rawLine) => {
    const line = rawLine.trim();
    if (!line) return;
    let evt;
    try {
      evt = JSON.parse(line);
    } catch {
      return;
    }
    events++;
    if (evt.type === "content") {
      if (firstContentAt === null) firstContentAt = Date.now() - startedAt;
      content += evt.delta || "";
    } else if (evt.type === "thinking") {
      thinking += evt.delta || "";
    } else if (evt.type === "error") {
      error = evt.message || "error";
    } else if (evt.type === "map") {
      map = evt.map;
    } else if (evt.type === "stats") {
      stats = evt;
    } else if (evt.type === "tool") {
      let entry = tools.find((t) => t.id === evt.id);
      if (!entry) {
        entry = { id: evt.id, name: evt.name, status: evt.status, ms: evt.ms };
        tools.push(entry);
      } else {
        entry.status = evt.status;
        entry.ms = evt.ms;
      }
      if (evt.map) map = evt.map;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      consume(buffer.slice(0, nl));
      buffer = buffer.slice(nl + 1);
    }
  }
  buffer += decoder.decode();
  consume(buffer);

  console.log("EVENTS:", events);
  console.log("TIME TO FIRST CONTENT:", firstContentAt === null ? "—" : `${firstContentAt}ms`);
  console.log("CONTENT:", content.slice(0, 500) || "—");
  console.log("THINKING CHARS:", thinking.length);
  console.log(
    "TOOLS:",
    tools
      .map((t) => `${t.name}(${t.status}${t.ms != null ? `, ${t.ms}ms` : ""})`)
      .join(", ") || "—",
  );
  console.log("MAP:", map ? map.query : "NO MAP");
  console.log(
    "STATS:",
    stats
      ? `${stats.tokens} tokens, ${stats.tokensPerSecond} tok/s, ${stats.durationMs}ms`
      : "—",
  );
  if (error) console.log("ERROR:", error);
}
