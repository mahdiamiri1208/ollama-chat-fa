import fs from "node:fs";
import path from "node:path";
import { getOllamaBaseUrl } from "../../../lib/config.mjs";
import { jsonResponse } from "../../../lib/http.mjs";
import { loadStoreData } from "../../../lib/store.mjs";

export const runtime = "nodejs";

async function checkOllama() {
  try {
    const res = await fetch(`${getOllamaBaseUrl()}/api/tags`, {
      signal: AbortSignal.timeout(2500),
    });
    return res.ok ? "ok" : `http_${res.status}`;
  } catch {
    return "unreachable";
  }
}

export async function GET() {
  const ollama = await checkOllama();
  const embeddingsPath = path.join(process.cwd(), "data", "embeddings.json");
  const checks = {
    ollama,
    storeData: loadStoreData()?.products?.length ? "ok" : "missing",
    embeddings: fs.existsSync(embeddingsPath) ? "ok" : "missing",
  };
  const healthy = Object.values(checks).every((value) => value === "ok");
  return jsonResponse(
    {
      status: healthy ? "ok" : "degraded",
      uptimeSeconds: Math.round(process.uptime()),
      checks,
    },
    healthy ? 200 : 503,
    { "Cache-Control": "no-store" },
  );
}
