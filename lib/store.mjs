import fs from "node:fs";
import path from "node:path";

const DATA_DIR = path.join(process.cwd(), "data");

function createCachedJsonLoader(filePath) {
  let mtimeMs = -1;
  let value = null;

  return function load() {
    try {
      const stat = fs.statSync(filePath);
      if (value !== null && mtimeMs === stat.mtimeMs) return value;
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8"));
      value = parsed;
      mtimeMs = stat.mtimeMs;
      return parsed;
    } catch {
      return null;
    }
  };
}

// فایل‌ها فقط وقتی دوباره خوانده و پارس می‌شوند که روی دیسک تغییر کرده باشند.
export const loadStoreData = createCachedJsonLoader(
  path.join(DATA_DIR, "store-data.json"),
);
export const loadStoreInfo = createCachedJsonLoader(
  path.join(DATA_DIR, "store-info.json"),
);
