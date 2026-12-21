import { getEmbedModel, getOllamaBaseUrl } from "./config.mjs";

export const OLLAMA_BASE_URL = getOllamaBaseUrl();
export const EMBED_MODEL = getEmbedModel();

/**
 * @param {string[]} texts
 * @param {AbortSignal} [signal]
 * @returns {Promise<number[][]>}
 */
export async function embedTexts(texts, signal) {
  const res = await fetch(`${getOllamaBaseUrl()}/api/embed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: getEmbedModel(), input: texts }),
    signal,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Ollama embed با کد ${res.status} پاسخ داد. ${text}`);
  }

  const data = await res.json();
  if (!Array.isArray(data.embeddings) || data.embeddings.length !== texts.length) {
    throw new Error("پاسخ نامعتبر از سرویس embed دریافت شد.");
  }
  return data.embeddings;
}
