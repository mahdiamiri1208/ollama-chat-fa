import { createSession, getDemoOtpCode, normalizePhone, sessionCookie } from "../../../../lib/auth.mjs";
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
  const code = String(body?.code ?? "").trim();
  if (!phone || !/^\d{6}$/.test(code)) {
    return jsonResponse({ error: "شماره همراه یا کد تأیید درست نیست." }, 401);
  }
  if (code !== getDemoOtpCode()) {
    logger.warn("auth_verify_failed", { client });
    return jsonResponse({ error: "کد تأیید نادرست است." }, 401);
  }

  const token = createSession(phone);
  logger.info("auth_login", { client });
  return jsonResponse(
    { user: { phone } },
    200,
    { "Set-Cookie": sessionCookie(token) },
  );
}
