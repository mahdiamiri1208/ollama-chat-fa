import { clearSessionCookie, destroySession, getSessionToken } from "../../../../lib/auth.mjs";
import { jsonResponse } from "../../../../lib/http.mjs";

export const runtime = "nodejs";

export async function POST(req) {
  destroySession(getSessionToken(req));
  return jsonResponse({ ok: true }, 200, { "Set-Cookie": clearSessionCookie() });
}
