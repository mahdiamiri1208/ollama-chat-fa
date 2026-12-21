import { useState } from "react";

export const ORDER_FORM_FIELDS = [
  { key: "province", label: "استان", required: true, placeholder: "مثلاً تهران" },
  { key: "city", label: "شهر", required: true, placeholder: "مثلاً تهران" },
  { key: "street", label: "خیابان", required: true, placeholder: "نام خیابان" },
  { key: "alley", label: "کوچه", required: false, placeholder: "اختیاری" },
  { key: "plaque", label: "پلاک", required: true, placeholder: "شماره پلاک" },
  { key: "unit", label: "واحد / طبقه", required: false, placeholder: "اختیاری" },
  {
    key: "postal_code",
    label: "کد پستی (۱۰ رقم)",
    required: true,
    placeholder: "۱۰ رقم",
    inputMode: "numeric",
    maxLength: 10,
  },
  {
    key: "discount_code",
    label: "کد تخفیف (اختیاری)",
    required: false,
    placeholder: "مثلاً WELCOME10",
  },
];

export function OrderForm({ form, onSubmit, disabled }) {
  const [values, setValues] = useState(() => {
    /** @type {Record<string, string>} */
    const initial = {};
    for (const field of ORDER_FORM_FIELDS) {
      initial[field.key] = String(form?.values?.[field.key] ?? "");
    }
    return initial;
  });
  const [submitted, setSubmitted] = useState(false);
  const locked = Boolean(disabled || submitted);

  function update(key, value) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (locked) return;
    setSubmitted(true);
    onSubmit(values);
  }

  return (
    <form className={`order-form ${form?.error ? "has-error" : ""}`} onSubmit={handleSubmit}>
      <div className="order-form-head">
        <span>اطلاعات ارسال سفارش</span>
        <span className="order-form-ref">شناسه: {form?.orderRef}</span>
      </div>
      {form?.error && <div className="order-form-error">{form.error}</div>}
      <div className="order-form-grid">
        {ORDER_FORM_FIELDS.map((field) => (
          <label
            className={`order-field ${field.required ? "required" : ""}`}
            key={field.key}
          >
            <span>{field.label}</span>
            <input
              type="text"
              value={values[field.key]}
              onChange={(event) => update(field.key, event.target.value)}
              placeholder={field.placeholder}
              required={field.required}
              disabled={locked}
              inputMode={field.inputMode}
              maxLength={field.maxLength}
              autoComplete="off"
            />
          </label>
        ))}
      </div>
      <div className="order-form-foot">
        <button className="order-form-submit" type="submit" disabled={locked}>
          {submitted || disabled ? "ارسال شد" : "ثبت اطلاعات سفارش"}
        </button>
      </div>
    </form>
  );
}
