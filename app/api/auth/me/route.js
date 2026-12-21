import { getSessionUser } from "../../../../lib/auth.mjs";
import { jsonResponse } from "../../../../lib/http.mjs";

export const runtime = "nodejs";

export async function GET(req) {
  const phone = getSessionUser(req);
  if (!phone) {
    return jsonResponse({ error: "وارد حساب کاربری خود نشده‌اید." }, 401);
  }
  return jsonResponse({ user: { phone } });
}
