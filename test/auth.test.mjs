import test from "node:test";
import assert from "node:assert/strict";

process.env.OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";
delete process.env.DEMO_OTP_CODE;

const { normalizePhone, resetAuthState } = await import("../lib/auth.mjs");
const { resetRateLimits } = await import("../lib/http.mjs");
const { POST: requestCode } = await import("../app/api/auth/request-code/route.js");
const { POST: verifyCode } = await import("../app/api/auth/verify/route.js");
const { GET: me } = await import("../app/api/auth/me/route.js");
const { POST: logout } = await import("../app/api/auth/logout/route.js");

test.beforeEach(() => {
  resetAuthState();
  resetRateLimits();
});

function postJson(path, body, headers = {}) {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function cookieFrom(res) {
  const header = res.headers.get("set-cookie") || "";
  const match = /chat_session=([^;]+)/.exec(header);
  return match ? `chat_session=${match[1]}` : "";
}

test("normalizePhone accepts Persian digits and +98 forms", () => {
  assert.equal(normalizePhone("۰۹۱۲۳۴۵۶۷۸۹"), "09123456789");
  assert.equal(normalizePhone("+98 912-345-6789"), "09123456789");
  assert.equal(normalizePhone("00989123456789"), "09123456789");
  assert.equal(normalizePhone("12345"), null);
  assert.equal(normalizePhone("08123456789"), null);
});

test("auth flow: request code, verify, me, and logout", async () => {
  const invalid = await requestCode(postJson("/api/auth/request-code", { phone: "123" }));
  assert.equal(invalid.status, 400);

  const requested = await requestCode(postJson("/api/auth/request-code", { phone: "۰۹۱۲۳۴۵۶۷۸۹" }));
  assert.equal(requested.status, 200);
  assert.deepEqual(await requested.json(), {
    ok: true,
    phone: "09123456789",
    message: "کد تأیید ارسال شد. کد را وارد کنید.",
  });

  const wrong = await verifyCode(
    postJson("/api/auth/verify", { phone: "09123456789", code: "000000" }),
  );
  assert.equal(wrong.status, 401);
  assert.match((await wrong.json()).error, /کد تأیید نادرست است/);

  const verified = await verifyCode(
    postJson("/api/auth/verify", { phone: "09123456789", code: "123456" }),
  );
  assert.equal(verified.status, 200);
  assert.deepEqual(await verified.json(), { user: { phone: "09123456789" } });
  const cookie = cookieFrom(verified);
  assert.ok(cookie, "verify must set the session cookie");
  assert.match(verified.headers.get("set-cookie"), /HttpOnly/);

  const who = await me(new Request("http://localhost/api/auth/me", { headers: { Cookie: cookie } }));
  assert.equal(who.status, 200);
  assert.deepEqual(await who.json(), { user: { phone: "09123456789" } });

  const anonymous = await me(new Request("http://localhost/api/auth/me"));
  assert.equal(anonymous.status, 401);

  const loggedOut = await logout(
    postJson("/api/auth/logout", {}, { Cookie: cookie }),
  );
  assert.equal(loggedOut.status, 200);
  assert.match(loggedOut.headers.get("set-cookie"), /Max-Age=0/);

  const afterLogout = await me(
    new Request("http://localhost/api/auth/me", { headers: { Cookie: cookie } }),
  );
  assert.equal(afterLogout.status, 401);
});

test("auth sessions are independent per user", async () => {
  const a = await verifyCode(postJson("/api/auth/verify", { phone: "09120000001", code: "123456" }));
  const b = await verifyCode(postJson("/api/auth/verify", { phone: "09120000002", code: "123456" }));
  const cookieA = cookieFrom(a);
  const cookieB = cookieFrom(b);
  assert.notEqual(cookieA, cookieB);

  const meA = await me(new Request("http://localhost/api/auth/me", { headers: { Cookie: cookieA } }));
  const meB = await me(new Request("http://localhost/api/auth/me", { headers: { Cookie: cookieB } }));
  assert.deepEqual(await meA.json(), { user: { phone: "09120000001" } });
  assert.deepEqual(await meB.json(), { user: { phone: "09120000002" } });
});
