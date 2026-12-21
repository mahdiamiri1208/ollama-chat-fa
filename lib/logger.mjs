// ورودی JSON ساختاریافته برای لاگ‌های سرور؛ هر خط یک شیء JSON است.
/** @param {string} level @param {string} event @param {Record<string, any>} fields */
function emit(level, event, fields) {
  const ts = new Date().toISOString();
  let line;
  try {
    line = JSON.stringify({ ts, level, event, ...fields });
  } catch {
    line = JSON.stringify({ ts, level, event, note: "log_serialize_failed" });
  }
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const logger = {
  /** @param {string} event @param {Record<string, any>} [fields] */
  info: (event, fields = {}) => emit("info", event, fields),
  /** @param {string} event @param {Record<string, any>} [fields] */
  warn: (event, fields = {}) => emit("warn", event, fields),
  /** @param {string} event @param {Record<string, any>} [fields] */
  error: (event, fields = {}) => emit("error", event, fields),
};
