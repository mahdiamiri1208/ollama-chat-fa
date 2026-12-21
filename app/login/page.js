"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import "../chat.css";
import { toLatinDigits } from "../chat/helpers";

export default function LoginPage() {
  const router = useRouter();
  const [step, setStep] = useState("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/me")
      .then((res) => {
        if (!cancelled && res.ok) router.replace("/");
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function requestCode(event) {
    event.preventDefault();
    setError("");
    const normalized = toLatinDigits(phone).replace(/[\s-]/g, "");
    if (!/^09\d{9}$/.test(normalized)) {
      setError("شماره همراه معتبر نیست. مثال: ۰۹۱۲۳۴۵۶۷۸۹");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/request-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: normalized }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || data?.error) {
        setError(data?.error || "ارسال کد ممکن نشد.");
        return;
      }
      setPhone(data.phone || normalized);
      setInfo("کد تأیید ارسال شد.");
      setStep("code");
    } catch {
      setError("ارتباط با سرور برقرار نشد.");
    } finally {
      setLoading(false);
    }
  }

  async function verifyCode(event) {
    event.preventDefault();
    setError("");
    const normalizedCode = toLatinDigits(code).replace(/\s/g, "");
    if (!/^\d{6}$/.test(normalizedCode)) {
      setError("کد تأیید باید ۶ رقم باشد.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, code: normalizedCode }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || data?.error) {
        setError(data?.error || "ورود ممکن نشد.");
        return;
      }
      router.replace("/");
    } catch {
      setError("ارتباط با سرور برقرار نشد.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="viewport" dir="rtl" lang="fa">
      <div className="login-shell">
        <div className="login-card">
          <div className="login-brand">
            <span className="brand-mark">چ</span>
            <div>
              <h1>ورود به چت فروشگاه</h1>
              <p>برای ثبت سفارش و داشتن گفتگوهای خودتان وارد شوید.</p>
            </div>
          </div>

          {step === "phone" ? (
            <form className="login-form" onSubmit={requestCode}>
              <label className="login-field">
                <span>شماره همراه</span>
                <input
                  type="tel"
                  dir="ltr"
                  inputMode="numeric"
                  autoComplete="tel"
                  placeholder="09123456789"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  disabled={loading}
                  autoFocus
                />
              </label>
              {error && <div className="login-error">{error}</div>}
              <button className="login-submit" type="submit" disabled={loading}>
                {loading ? "در حال ارسال…" : "دریافت کد تأیید"}
              </button>
              <p className="login-hint">
                در این نسخه‌ی نمایشی پیامک واقعی ارسال نمی‌شود؛ کد تأیید آزمایشی{" "}
                <strong dir="ltr">123456</strong> است.
              </p>
            </form>
          ) : (
            <form className="login-form" onSubmit={verifyCode}>
              <p className="login-info">
                {info} شماره: <strong dir="ltr">{phone}</strong>
              </p>
              <label className="login-field">
                <span>کد تأیید ۶ رقمی</span>
                <input
                  type="text"
                  dir="ltr"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="123456"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  disabled={loading}
                  autoFocus
                />
              </label>
              {error && <div className="login-error">{error}</div>}
              <button className="login-submit" type="submit" disabled={loading}>
                {loading ? "در حال ورود…" : "ورود"}
              </button>
              <button
                className="link-btn login-back"
                type="button"
                onClick={() => {
                  setStep("phone");
                  setCode("");
                  setError("");
                }}
                disabled={loading}
              >
                تغییر شماره همراه
              </button>
              <p className="login-hint">
                کد تأیید آزمایشی این نسخه: <strong dir="ltr">123456</strong>
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
