import { useEffect, useRef, useState } from "react";
import { toPersianNumber } from "./helpers";

const MAP_W = 460;
const MAP_H = 380;
const MAP_PAD = 32;

const CATEGORY_META = {
  audio: { label: "صوتی", color: "var(--cat-audio)" },
  power: { label: "شارژ و برق", color: "var(--cat-power)" },
  computing: { label: "کامپیوتر", color: "var(--cat-computing)" },
  wearable: { label: "پوشیدنی", color: "var(--cat-wearable)" },
  networking: { label: "شبکه", color: "var(--cat-networking)" },
  smart_home: { label: "خانه هوشمند", color: "var(--cat-smart-home)" },
  camera: { label: "دوربین", color: "var(--cat-camera)" },
  furniture: { label: "مبلمان", color: "var(--cat-furniture)" },
};
const CATEGORY_ORDER = [
  "audio",
  "power",
  "computing",
  "wearable",
  "networking",
  "smart_home",
  "camera",
  "furniture",
];
const catColor = (cat) => CATEGORY_META[cat]?.color ?? "var(--text-faint)";
const catLabel = (cat) => CATEGORY_META[cat]?.label ?? "سایر";

// پوسته‌ی محدب (convex hull) نقاط هر دسته — برای رسم «خوشه‌ها» روی نقشه.
function convexHull(pts) {
  if (pts.length < 3) return null;
  const p = [...pts].sort((a, b) => a.cx - b.cx || a.cy - b.cy);
  const cross = (o, a, b) =>
    (a.cx - o.cx) * (b.cy - o.cy) - (a.cy - o.cy) * (b.cx - o.cx);
  const lower = [];
  for (const pt of p) {
    while (
      lower.length >= 2 &&
      cross(lower[lower.length - 2], lower[lower.length - 1], pt) <= 0
    )
      lower.pop();
    lower.push(pt);
  }
  const upper = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const pt = p[i];
    while (
      upper.length >= 2 &&
      cross(upper[upper.length - 2], upper[upper.length - 1], pt) <= 0
    )
      upper.pop();
    upper.push(pt);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

export function MapView({ map }) {
  const [selectedId, setSelectedId] = useState(null);
  const [hoverId, setHoverId] = useState(null);
  const [queryOpen, setQueryOpen] = useState(false);
  const [mode, setMode] = useState("2d");
  const [yaw, setYaw] = useState(-0.55);
  const [pitch, setPitch] = useState(0.32);
  const dragRef = useRef(null);
  const movedRef = useRef(false);

  useEffect(() => {
    setSelectedId(null);
    setHoverId(null);
    setQueryOpen(false);
  }, [map]);

  const matchSet = new Set(map.matchIds);
  const selected = map.points.find((p) => p.id === selectedId) || null;
  const hovered = map.points.find((p) => p.id === hoverId) || null;

  // map.points is already sorted by hybrid match score (desc), so index = rank.
  const matches = map.points.filter((p) => matchSet.has(p.id));
  const rankOf = new Map(matches.map((p, i) => [p.id, i + 1]));
  // نزدیک‌ترین‌ها همیشه برای کشیدن خط استفاده می‌شوند (حتی زیر آستانه، کم‌رنگ).
  const nearest = map.points.slice(0, map.topK || 5);
  const top = map.points[0];
  const nearestList = map.points.slice(0, 5);

  const has3d =
    typeof map.queryPoint.z === "number" &&
    map.points.every((p) => typeof p.z === "number");

  // دسته‌های موجود، به ترتیب ثابت + هر دسته‌ی ناشناس.
  const knownCats = CATEGORY_ORDER.filter((c) =>
    map.points.some((p) => p.category === c),
  );
  const extraCats = [
    ...new Set(map.points.map((p) => p.category)),
  ].filter((c) => c && !CATEGORY_META[c]);
  const categoryKeys = [...knownCats, ...extraCats];

  /* ------------------------------------------------------ 2D projection */
  const xs = [...map.points.map((p) => p.x), map.queryPoint.x];
  const ys = [...map.points.map((p) => p.y), map.queryPoint.y];
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const spanX = Math.max(...xs) - minX || 1;
  const spanY = Math.max(...ys) - minY || 1;
  const sx = (x) => MAP_PAD + ((x - minX) / spanX) * (MAP_W - 2 * MAP_PAD);
  const sy = (y) => MAP_H - MAP_PAD - ((y - minY) / spanY) * (MAP_H - 2 * MAP_PAD);
  const qx = sx(map.queryPoint.x);
  const qy = sy(map.queryPoint.y);

  // خوشه‌های دسته‌ها (فقط دسته‌هایی که حداقل ۳ نقطه دارند hull می‌گیرند).
  const hulls = knownCats
    .map((cat) => {
      const pts = map.points
        .filter((p) => p.category === cat)
        .map((p) => ({ cx: sx(p.x), cy: sy(p.y) }));
      const hull = convexHull(pts);
      if (!hull) return null;
      const cxm = hull.reduce((s, p) => s + p.cx, 0) / hull.length;
      const cym = hull.reduce((s, p) => s + p.cy, 0) / hull.length;
      const expanded = hull.map((p) => ({
        x: cxm + (p.cx - cxm) * 1.18,
        y: cym + (p.cy - cym) * 1.18,
      }));
      return { cat, expanded, label: { x: cxm, y: cym } };
    })
    .filter(Boolean);

  /* ------------------------------------------------------ 3D projection */
  const all3 = [
    ...map.points,
    { x: map.queryPoint.x, y: map.queryPoint.y, z: map.queryPoint.z || 0 },
  ];
  const maxR =
    Math.max(...all3.map((p) => Math.hypot(p.x, p.y, p.z || 0))) || 1;
  const r3 = Math.min(MAP_W, MAP_H) / 2 - MAP_PAD;
  const k3 = (r3 * 0.92) / maxR;
  const cyaw = Math.cos(yaw);
  const syaw = Math.sin(yaw);
  const cpit = Math.cos(pitch);
  const spit = Math.sin(pitch);
  const proj3 = (p) => {
    const x0 = p.x * k3;
    const y0 = p.y * k3;
    const z0 = (p.z || 0) * k3;
    const x1 = x0 * cyaw - z0 * syaw;
    const z1 = x0 * syaw + z0 * cyaw;
    const y2 = y0 * cpit - z1 * spit;
    const z2 = y0 * spit + z1 * cpit;
    const persp = 1 / (1 + z2 / (r3 * 3));
    return {
      px: MAP_W / 2 + x1 * persp,
      py: MAP_H / 2 - y2 * persp,
      depth: z2,
      persp,
    };
  };
  const pts3 = map.points
    .map((p) => ({ p, ...proj3(p) }))
    .sort((a, b) => a.depth - b.depth);
  const q3 = proj3(all3[all3.length - 1]);
  const projById = new Map(pts3.map((o) => [o.p.id, o]));

  /* ---------------------------------------------------------- handlers */
  function pick(id) {
    setSelectedId((prev) => (prev === id ? null : id));
  }
  function dotClick(id) {
    if (movedRef.current) return;
    pick(id);
  }
  function onPointerDown(e) {
    if (mode !== "3d") return;
    dragRef.current = { x: e.clientX, y: e.clientY, yaw, pitch };
    movedRef.current = false;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }
  function onPointerMove(e) {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) movedRef.current = true;
    setYaw(d.yaw + dx * 0.01);
    setPitch(Math.max(-1.35, Math.min(1.35, d.pitch - dy * 0.01)));
  }
  function onPointerUp() {
    dragRef.current = null;
  }

  const tipX = hovered ? sx(hovered.x) : 0;
  const tipShift =
    tipX < MAP_W * 0.33 ? "0%" : tipX > MAP_W * 0.66 ? "-100%" : "-50%";

  const varPct =
    mode === "3d"
      ? map.varianceExplained
      : map.varianceExplained2d ?? map.varianceExplained;
  const dims = mode === "3d" ? 3 : 2;

  return (
    <div className="map-view">
      <div className="map-query">
        سؤال: <strong>{map.query}</strong>
      </div>

      <div className={`map-qsum ${queryOpen ? "open" : ""}`}>
        <div className="qsum-line">
          <span className="qsum-label">شباهت نزدیک‌ترین محصول به سؤالت:</span>
          <span className="qsum-num">{toPersianNumber(top.sim.toFixed(2))}</span>
        </div>
        <div className="qsum-sub">
          <span className="qsum-name">«{top.name}»</span>
          {matches.length > 0
            ? ` · ${toPersianNumber(matches.length)} نتیجهٔ پذیرفته‌شده`
            : " · نتیجهٔ مطمئنی پیدا نشد"}
        </div>
      </div>

      <div className="map-mode" role="tablist" aria-label="نمای نقشه">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "2d"}
          className={mode === "2d" ? "on" : ""}
          onClick={() => setMode("2d")}
        >
          دوبعدی
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "3d"}
          className={mode === "3d" ? "on" : ""}
          onClick={() => setMode("3d")}
          disabled={!has3d}
          title={has3d ? "نمای سه‌بعدی" : "داده‌ی سه‌بعدی موجود نیست"}
        >
          سه‌بعدی
        </button>
      </div>

      <div className="map-svg-wrap">
        <svg
          viewBox={`0 0 ${MAP_W} ${MAP_H}`}
          className={`map-svg ${mode === "3d" ? "is-3d" : ""}`}
          role="group"
          aria-label="نقشه معنایی محصولات و سؤال کاربر"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerLeave={onPointerUp}
        >
          {mode === "2d" ? (
            <>
              {hulls.map((h) => (
                <polygon
                  key={`hull-${h.cat}`}
                  className="map-hull"
                  points={h.expanded.map((p) => `${p.x},${p.y}`).join(" ")}
                  style={{ fill: catColor(h.cat), stroke: catColor(h.cat) }}
                />
              ))}
              {nearest.map((p) => (
                <line
                  key={`link-${p.id}`}
                  className={`map-link ${matchSet.has(p.id) ? "" : "faint"}`}
                  x1={qx}
                  y1={qy}
                  x2={sx(p.x)}
                  y2={sy(p.y)}
                />
              ))}
              {map.points.map((p) => {
                const isMatch = matchSet.has(p.id);
                const rank = rankOf.get(p.id);
                const cx = sx(p.x);
                const cy = sy(p.y);
                return (
                  <g key={p.id}>
                    <circle
                      className={`map-dot ${isMatch ? "match" : ""} ${p.id === selectedId ? "sel" : ""} ${p.id === hoverId ? "hov" : ""}`}
                      cx={cx}
                      cy={cy}
                      r={isMatch ? 9.5 : 4.2}
                      style={{ fill: catColor(p.category) }}
                      tabIndex={0}
                      role="button"
                      aria-label={`${p.name}، دسته ${catLabel(p.category)}، شباهت ${toPersianNumber(p.sim.toFixed(2))}`}
                      onClick={() => pick(p.id)}
                      onMouseEnter={() => setHoverId(p.id)}
                      onMouseLeave={() =>
                        setHoverId((h) => (h === p.id ? null : h))
                      }
                      onFocus={() => setHoverId(p.id)}
                      onBlur={() => setHoverId((h) => (h === p.id ? null : h))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          pick(p.id);
                        }
                      }}
                    />
                    {isMatch && (
                      <text
                        className="map-rank"
                        x={cx}
                        y={cy}
                        textAnchor="middle"
                        dominantBaseline="central"
                      >
                        {toPersianNumber(rank)}
                      </text>
                    )}
                  </g>
                );
              })}
              {hulls.map((h) => (
                <text
                  key={`catlabel-${h.cat}`}
                  className="map-cat-label"
                  x={h.label.x}
                  y={h.label.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  style={{ fill: catColor(h.cat) }}
                >
                  {catLabel(h.cat)}
                </text>
              ))}
              <g
                className={`map-query-point ${queryOpen ? "open" : ""}`}
                transform={`translate(${qx},${qy})`}
                role="button"
                tabIndex={0}
                aria-label="سؤال شما — نمایش شباهت‌ها"
                onClick={() => setQueryOpen((v) => !v)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setQueryOpen((v) => !v);
                  }
                }}
              >
                <rect
                  x={-8}
                  y={-8}
                  width={16}
                  height={16}
                  transform="rotate(45)"
                />
              </g>
              <text
                className="map-query-label"
                x={qx}
                y={qy - 17}
                textAnchor="middle"
              >
                سؤال شما
              </text>
            </>
          ) : (
            <>
              {nearest.map((p) => {
                const pr = projById.get(p.id);
                if (!pr) return null;
                return (
                  <line
                    key={`l3-${p.id}`}
                    className={`map-link ${matchSet.has(p.id) ? "" : "faint"}`}
                    x1={q3.px}
                    y1={q3.py}
                    x2={pr.px}
                    y2={pr.py}
                  />
                );
              })}
              {pts3.map(({ p, px, py, persp }) => {
                const isMatch = matchSet.has(p.id);
                const rank = rankOf.get(p.id);
                return (
                  <g key={p.id}>
                    <circle
                      className={`map-dot ${isMatch ? "match" : ""} ${p.id === selectedId ? "sel" : ""} ${p.id === hoverId ? "hov" : ""}`}
                      cx={px}
                      cy={py}
                      r={(isMatch ? 9.5 : 4.2) * Math.max(0.55, persp)}
                      style={{
                        fill: catColor(p.category),
                        opacity: isMatch ? 1 : Math.min(0.85, 0.3 + persp * 0.5),
                      }}
                      tabIndex={0}
                      role="button"
                      aria-label={`${p.name}، دسته ${catLabel(p.category)}، شباهت ${toPersianNumber(p.sim.toFixed(2))}`}
                      onClick={() => dotClick(p.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          pick(p.id);
                        }
                      }}
                    />
                    {isMatch && (
                      <text
                        className="map-rank"
                        x={px}
                        y={py}
                        textAnchor="middle"
                        dominantBaseline="central"
                      >
                        {toPersianNumber(rank)}
                      </text>
                    )}
                  </g>
                );
              })}
              <g
                className={`map-query-point ${queryOpen ? "open" : ""}`}
                transform={`translate(${q3.px},${q3.py})`}
                role="button"
                tabIndex={0}
                aria-label="سؤال شما — نمایش شباهت‌ها"
                onClick={() => setQueryOpen((v) => !v)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setQueryOpen((v) => !v);
                  }
                }}
              >
                <rect
                  x={-8}
                  y={-8}
                  width={16}
                  height={16}
                  transform="rotate(45)"
                />
              </g>
            </>
          )}
        </svg>

        {mode === "3d" && <div className="map-3d-hint">برای چرخش بکشید</div>}

        {hovered && mode === "2d" && (
          <div
            className="map-tip"
            style={{
              left: `${(sx(hovered.x) / MAP_W) * 100}%`,
              top: `${(sy(hovered.y) / MAP_H) * 100}%`,
              transform: `translate(${tipShift}, calc(-100% - 12px))`,
            }}
          >
            <strong>{hovered.name}</strong>
            <span>
              {catLabel(hovered.category)} · شباهت{" "}
              {toPersianNumber(hovered.sim.toFixed(2))}
              {rankOf.has(hovered.id) &&
                ` · رتبه ${toPersianNumber(rankOf.get(hovered.id))}`}
            </span>
            {typeof hovered.price === "number" && (
              <span>
                {toPersianNumber(hovered.price.toLocaleString("fa-IR"))} تومان
                {typeof hovered.stock === "number" &&
                  (hovered.stock > 0
                    ? ` · ${toPersianNumber(hovered.stock)} عدد موجود`
                    : " · ناموجود")}
              </span>
            )}
          </div>
        )}
      </div>

      {queryOpen && (
        <div className="map-query-card" aria-live="polite">
          <div className="qcard-head">
            شباهت سؤال «{map.query}» به نزدیک‌ترین محصولات
          </div>
          {nearestList.map((p, i) => (
            <div className="qcard-row" key={p.id}>
              <span className="qcard-rank">{toPersianNumber(i + 1)}</span>
              <span className="qcard-name">{p.name}</span>
              <span className="qcard-sim">
                {toPersianNumber(p.sim.toFixed(2))}
              </span>
            </div>
          ))}
          <div className="qcard-foot">
            آستانه {toPersianNumber(map.threshold)} · عدد بزرگ‌تر = نزدیک‌تر
          </div>
        </div>
      )}

      <p className="map-caption">
        هر نقطه یک محصول است و رنگش دسته‌ی آن را نشان می‌دهد. خط‌چین پررنگ از
        «سؤال شما» به نتیجه‌های پذیرفته‌شده کشیده می‌شود و خط‌چین کم‌رنگ به
        نزدیک‌ترین محصولاتِ ردشده. شماره‌ی نقطه‌ها رتبه‌ی تطابق است.
      </p>

      <div className="map-cats">
        {categoryKeys.map((cat) => (
          <span key={cat} className="cat-chip">
            <span
              className="cat-dot"
              style={{ background: catColor(cat) }}
            />
            {catLabel(cat)}
          </span>
        ))}
      </div>

      <div className="map-legend">
        <span>
          <span className="legend-dot match">۱</span> نتیجه (شماره = رتبه)
        </span>
        <span>
          <span className="legend-line" /> نتیجهٔ پذیرفته‌شده
        </span>
        <span>
          <span className="legend-line faint" /> نزدیک‌ترین (ردشده)
        </span>
        <span>
          <span className="legend-diamond" /> سؤال شما
        </span>
      </div>

      <div className="map-detail" aria-live="polite">
        {selected ? (
          <>
            <strong>{selected.name}</strong>
            <span>
              {catLabel(selected.category)} · شباهت:{" "}
              {toPersianNumber(selected.sim.toFixed(2))}
              {typeof selected.price === "number" &&
                ` — ${toPersianNumber(selected.price.toLocaleString("fa-IR"))} تومان`}
              {typeof selected.stock === "number" &&
                (selected.stock > 0
                  ? ` — ${toPersianNumber(selected.stock)} عدد موجود`
                  : " — ناموجود")}
            </span>
          </>
        ) : (
          <span className="map-detail-hint">
            روی یک نقطه یا نوار بزن تا جزئیات محصول را ببینی.
          </span>
        )}
      </div>

      <div className="map-bars-head">
        <span>رتبه‌بندی تطابق</span>
        <span className="map-threshold-note">
          خط‌چین = آستانه {toPersianNumber(map.threshold)}
        </span>
      </div>

      <div className="map-bars">
        {map.points.slice(0, 8).map((p) => {
          const rank = rankOf.get(p.id);
          return (
            <button
              key={p.id}
              type="button"
              className={`bar-row ${matchSet.has(p.id) ? "match" : ""} ${p.id === selectedId ? "sel" : ""}`}
              onClick={() => pick(p.id)}
              onMouseEnter={() => setHoverId(p.id)}
              onMouseLeave={() => setHoverId((h) => (h === p.id ? null : h))}
            >
              <span className={`bar-rank ${rank ? "on" : ""}`}>
                {rank ? toPersianNumber(rank) : "·"}
              </span>
              <span className="bar-name" title={p.name}>
                {p.name}
              </span>
              <span className="bar-track">
                <span
                  className="bar-fill"
                  style={{ width: `${Math.min(100, p.sim * 100)}%` }}
                />
                <span
                  className="bar-threshold"
                  style={{ insetInlineStart: `${map.threshold * 100}%` }}
                />
              </span>
              <span className="bar-num">
                {toPersianNumber(p.sim.toFixed(2))}
              </span>
            </button>
          );
        })}
      </div>

      <p className="map-note">
        این نقشه تصویر {mode === "3d" ? "سه‌بعدی" : "دوبعدی"}ِ فضای{" "}
        {toPersianNumber(map.dim)}بعدی است (حدود{" "}
        {toPersianNumber(Math.round(varPct * 100))}٪ اطلاعات در {toPersianNumber(dims)}{" "}
        بُعد حفظ شده)؛ فاصله‌ی نقاط تقریبی است. عدد شباهت دقیق است و از ضرب
        داخلی بردار سؤال در بردار هر محصول به دست می‌آید.
      </p>
    </div>
  );
}
