import { normalizePhone } from "../../../../lib/auth.mjs";
import { checkRateLimit, clientKey, jsonResponse, readBodyWithLimit } from "../../../../lib/http.mjs";
import { logger } from "../../../../lib/logger.mjs";

export const runtime = "nodejs";

export async function POST(req) {
  const client = clientKey(req);
  const limit = checkRateLimit(`auth:${client}`);
  if (!limit.allowed) {
    return jsonResponse(
      { error: "تعداد درخواست‌ها بیش از حد مجاز است؛ کمی بعد دوباره تلاش کنید." },
      429,
      { "Retry-After": String(limit.retryAfterSeconds) },
    );
  }

  const bodyResult = await readBodyWithLimit(req, 4096);
  if (!bodyResult.ok) return jsonResponse({ error: "حجم درخواست بیش از حد مجاز است." }, 413);

  let body;
  try {
    body = JSON.parse(bodyResult.text);
  } catch {
    return jsonResponse({ error: "درخواست نامعتبر است." }, 400);
  }

  const phone = normalizePhone(body?.phone);
  if (!phone) {
    return jsonResponse({ error: "شماره همراه معتبر نیست. مثال: 09123456789" }, 400);
  }

  logger.info("auth_code_requested", { client });
  return jsonResponse({
    ok: true,
    phone,
    message: "کد تأیید ارسال شد. کد را وارد کنید.",
  });
}
