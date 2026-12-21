import { getOllamaBaseUrl, isModelAllowed } from "../../../lib/config.mjs";
import { isAuthorized, jsonResponse } from "../../../lib/http.mjs";
import { logger } from "../../../lib/logger.mjs";

export const runtime = "nodejs";

export async function GET(req) {
  if (!isAuthorized(req)) {
    return jsonResponse({ error: "دسترسی غیرمجاز است." }, 401, {
      "WWW-Authenticate": "Bearer",
    });
  }

  try {
    const res = await fetch(`${getOllamaBaseUrl()}/api/tags`, {
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      logger.error("models_upstream_error", { status: res.status });
      return jsonResponse({ error: `Ollama با کد ${res.status} پاسخ داد.` }, 500);
    }

    const data = await res.json();
    const models = (data.models || [])
      .map((m) => m.name || m.model)
      .filter(Boolean)
      .filter(isModelAllowed);

    return jsonResponse({ models });
  } catch (err) {
    logger.error("models_fetch_failed", { error: err?.message || "unknown" });
    return jsonResponse(
      {
        error:
          "اتصال به Ollama برقرار نشد. مطمئن شوید با دستور «ollama serve» در حال اجراست.",
      },
      500,
    );
  }
}
