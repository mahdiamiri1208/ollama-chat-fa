import http from "node:http";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// سرور Ollama شبیه‌سازی‌شده برای تست‌های خودکار: پاسخ‌هایش بر اساس نشانه‌های
// داخل آخرین پیام کاربر انتخاب می‌شود و همه‌ی درخواست‌های chat/embed را ثبت می‌کند.
export async function startMockOllama({ port = 0 } = {}) {
  const stats = { embeds: [], chats: 0, chatBodies: [] };
  const script = [];

  function sendLine(res, obj) {
    try {
      if (res.writableEnded || res.destroyed) return;
      res.write(JSON.stringify(obj) + "\n");
    } catch {
      // کلاینت قطع شده است.
    }
  }

  function end(res) {
    try {
      if (!res.writableEnded) res.end();
    } catch {}
  }

  const server = http.createServer(async (req, res) => {
    res.on("error", () => {});
    let raw = "";
    for await (const chunk of req) raw += chunk;
    let body = {};
    try {
      body = JSON.parse(raw);
    } catch {}

    if (req.url === "/api/tags") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          models: [{ name: "gpt-oss:20b" }, { name: "qwen3:8b" }, { name: "llama3:8b" }],
        }),
      );
      return;
    }

    if (req.url === "/api/embed") {
      const inputs = Array.isArray(body.input) ? body.input : [body.input];
      stats.embeds.push(...inputs);
      if (inputs.some((t) => String(t).includes("slowmap"))) await sleep(3000);
      const vec = new Array(1024).fill(0);
      vec[0] = 1;
      try {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ embeddings: inputs.map(() => vec) }));
      } catch {}
      return;
    }

    if (req.url === "/api/chat") {
      stats.chats++;
      stats.chatBodies.push(body);

      const msgs = body.messages || [];
      const lastUser =
        [...msgs].reverse().find((m) => m.role === "user")?.content || "";
      const hasToolResult = msgs.some((m) => m.role === "tool");

      // تست‌هایی که به پاسخ‌های دقیق‌تر نیاز دارند، توالی چانک‌ها را از قبل می‌چینند.
      if (script.length > 0) {
        const chunks = script.shift();
        res.writeHead(200, { "Content-Type": "application/x-ndjson" });
        for (const chunk of chunks) {
          sendLine(res, chunk);
          await sleep(3);
        }
        end(res);
        return;
      }

      if (lastUser.includes("fail500")) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "mock upstream failure" }));
        return;
      }
      if (lastUser.includes("fail502once") && stats.chats === 1) {
        res.writeHead(502, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "transient gateway error" }));
        return;
      }

      res.writeHead(200, { "Content-Type": "application/x-ndjson" });
      const model = body.model;
      const doneChunk = (tokens, evalNs, totalNs) => ({
        model,
        message: { role: "assistant", content: "" },
        done: true,
        eval_count: tokens,
        eval_duration: evalNs,
        total_duration: totalNs,
      });

      const finishPlain = async () => {
        for (const c of ["پاسخ ", "ساده است."]) {
          sendLine(res, { model, message: { role: "assistant", content: c }, done: false });
          await sleep(10);
        }
        sendLine(res, doneChunk(8, 0.8e9, 1e9));
        end(res);
      };

      const finishTools = async (toolCalls, withThinking) => {
        if (withThinking) {
          sendLine(res, { model, message: { role: "assistant", content: "", thinking: "فکر " }, done: false });
          await sleep(10);
          sendLine(res, { model, message: { role: "assistant", content: "", thinking: "کردن..." }, done: false });
          await sleep(10);
        }
        sendLine(res, {
          model,
          message: { role: "assistant", content: "", tool_calls: toolCalls },
          done: false,
        });
        await sleep(5);
        sendLine(res, doneChunk(10, 1e9, 1.5e9));
        end(res);
      };

      const endWithAnswer = async () => {
        for (const c of ["بر اساس ", "داده‌های ", "فروشگاه: نتیجه آماده است."]) {
          sendLine(res, { model, message: { role: "assistant", content: c }, done: false });
          await sleep(10);
        }
        sendLine(res, doneChunk(15, 1.5e9, 2e9));
        end(res);
      };

      if (lastUser.includes("ABORTME")) {
        sendLine(res, { model, message: { role: "assistant", content: "", thinking: "شروع" }, done: false });
        for (let i = 0; i < 30; i++) {
          await sleep(100);
          if (res.destroyed || res.writableEnded) return;
          sendLine(res, { model, message: { role: "assistant", content: "ت" }, done: false });
        }
        sendLine(res, doneChunk(30, 3e9, 3.5e9));
        end(res);
        return;
      }

      if (lastUser.includes("LOOP_FOREVER")) {
        await finishTools(
          [{ id: `call_loop_${stats.chats}`, function: { name: "get_price_extremes", arguments: {} } }],
          false,
        );
        return;
      }

      if (!hasToolResult) {
        if (lastUser.includes("DUP_TOOL")) {
          const call = { id: "call_dup", function: { name: "get_price_extremes", arguments: {} } };
          sendLine(res, { model, message: { role: "assistant", content: "", tool_calls: [call] }, done: false });
          await sleep(5);
          sendLine(res, { model, message: { role: "assistant", content: "", tool_calls: [call] }, done: false });
          await sleep(5);
          sendLine(res, doneChunk(5, 0.5e9, 0.8e9));
          end(res);
          return;
        }
        if (lastUser.includes("CALL_TOOLS:")) {
          const spec = JSON.parse(
            lastUser.slice(lastUser.indexOf("CALL_TOOLS:") + "CALL_TOOLS:".length),
          );
          const toolCalls = spec.map((t, i) => ({
            id: t.id || `call_${i}`,
            function: { name: t.name, arguments: t.arguments },
          }));
          await finishTools(toolCalls, false);
          return;
        }
        if (lastUser.includes("unknowntool")) {
          await finishTools(
            [{ id: "call_x", function: { name: "does_not_exist", arguments: {} } }],
            false,
          );
          return;
        }
        if (lastUser.includes("badargs")) {
          await finishTools(
            [{ id: "call_b", function: { name: "list_products", arguments: "{bad" } }],
            false,
          );
          return;
        }
        if (lastUser.includes("pricetool")) {
          await finishTools(
            [{ id: "call_p", function: { name: "get_price_extremes", arguments: {} } }],
            true,
          );
          return;
        }
        if (
          lastUser.includes("plain") ||
          lastUser.includes("slowmap") ||
          lastUser.includes("fail502once")
        ) {
          await finishPlain();
          return;
        }

        // پیش‌فرض: فکر کردن + دو ابزار (کلیدواژه‌ای و معنایی) + پاسخ نهایی
        await finishTools(
          [
            { id: "call_1", function: { name: "list_products", arguments: { keyword: "گیمینگ" } } },
            { id: "call_2", function: { name: "search_products_semantic", arguments: { query: "لوازم گیمینگ" } } },
          ],
          true,
        );
        return;
      }

      await endWithAnswer();
      return;
    }

    res.writeHead(404);
    res.end("not found");
  });

  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  const actualPort = server.address().port;

  return {
    url: `http://127.0.0.1:${actualPort}`,
    stats,
    reset() {
      stats.embeds = [];
      stats.chats = 0;
      stats.chatBodies = [];
      script.length = 0;
    },
    setScript(responses) {
      script.length = 0;
      script.push(...responses);
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
