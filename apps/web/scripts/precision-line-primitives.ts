export type Attrs = Record<string, string>;
export type GlyphElement = [string, Attrs];
export type Pt = readonly [number, number];

export function f(n: number): string {
  return String(Number(n.toFixed(3)));
}

const K = 0.5523;

function toward(p: Pt, q: Pt, r: number): Pt {
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const len = Math.hypot(dx, dy);
  if (len === 0) return p;
  const t = Math.min(r, len / 2) / len;
  return [p[0] + dx * t, p[1] + dy * t];
}

export function poly(
  pts: ReadonlyArray<Pt>,
  r: number | ReadonlyArray<number>,
  close = true,
): string {
  const n = pts.length;
  let d = "";
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    if (p === undefined) continue;
    const rad = Array.isArray(r) ? (r[i] ?? 0) : r;
    const edge = !close && (i === 0 || i === n - 1);
    if (edge || !rad) {
      d += (d ? " L" : "M") + f(p[0]) + " " + f(p[1]);
      continue;
    }
    const prev = pts[(i - 1 + n) % n] ?? p;
    const next = pts[(i + 1) % n] ?? p;
    const a = toward(p, prev, rad);
    const b = toward(p, next, rad);
    const c1x = a[0] + (p[0] - a[0]) * K;
    const c1y = a[1] + (p[1] - a[1]) * K;
    const c2x = b[0] + (p[0] - b[0]) * K;
    const c2y = b[1] + (p[1] - b[1]) * K;
    d +=
      (d ? " L" : "M") +
      f(a[0]) +
      " " +
      f(a[1]) +
      " C" +
      f(c1x) +
      " " +
      f(c1y) +
      " " +
      f(c2x) +
      " " +
      f(c2y) +
      " " +
      f(b[0]) +
      " " +
      f(b[1]);
  }
  return d + (close ? " Z" : "");
}

export function polar(cx: number, cy: number, r: number, deg: number): Pt {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

export function gear(
  teeth: number,
  ro: number,
  ri: number,
  top: number,
  base: number,
  rad: number,
): string {
  const pts: Pt[] = [];
  const step = 360 / teeth;
  for (let i = 0; i < teeth; i++) {
    const c = -90 + i * step;
    pts.push(polar(12, 12, ri, c - (base * step) / 2));
    pts.push(polar(12, 12, ro, c - (top * step) / 2));
    pts.push(polar(12, 12, ro, c + (top * step) / 2));
    pts.push(polar(12, 12, ri, c + (base * step) / 2));
  }
  return poly(pts, rad);
}

export function arcArrow(r: number, a0: number, a1: number, head: number, ccw = false): string {
  const s = polar(12, 12, r, a0);
  const e = polar(12, 12, r, a1);
  const span = ccw ? (a0 - a1 + 360) % 360 : (a1 - a0 + 360) % 360;
  const a = (a1 * Math.PI) / 180;
  const dir = ccw ? -1 : 1;
  const t: Pt = [-Math.sin(a) * dir, Math.cos(a) * dir];
  const n: Pt = [Math.cos(a), Math.sin(a)];
  const w1: Pt = [e[0] - head * t[0] + head * 0.85 * n[0], e[1] - head * t[1] + head * 0.85 * n[1]];
  const w2: Pt = [e[0] - head * t[0] - head * 0.85 * n[0], e[1] - head * t[1] - head * 0.85 * n[1]];
  return (
    `M${f(s[0])} ${f(s[1])} A${f(r)} ${f(r)} 0 ${span > 180 ? 1 : 0} ${ccw ? 0 : 1} ${f(e[0])} ${f(e[1])} ` +
    `M${f(w1[0])} ${f(w1[1])} L${f(e[0])} ${f(e[1])} L${f(w2[0])} ${f(w2[1])}`
  );
}

export const P = (d: string, extra: Attrs = {}): GlyphElement => ["path", { d, ...extra }];
export const C = (cx: number, cy: number, r: number, extra: Attrs = {}): GlyphElement => [
  "circle",
  { cx: f(cx), cy: f(cy), r: f(r), ...extra },
];
export const DOT = (cx: number, cy: number, r = 1): GlyphElement => [
  "circle",
  { cx: f(cx), cy: f(cy), r: f(r), fill: "currentColor", stroke: "none" },
];
export const RECT = (x: number, y: number, w: number, h: number, rx = 1.5): GlyphElement => [
  "rect",
  { x: f(x), y: f(y), width: f(w), height: f(h), rx: f(rx) },
];
export const ELL = (cx: number, cy: number, rx: number, ry: number): GlyphElement => [
  "ellipse",
  { cx: f(cx), cy: f(cy), rx: f(rx), ry: f(ry) },
];

export const FOLDER_BODY = poly(
  [
    [3.75, 5.25],
    [9, 5.25],
    [11.25, 7.5],
    [20.25, 7.5],
    [20.25, 18.75],
    [3.75, 18.75],
  ],
  [1.5, 0.6, 0.6, 1.5, 1.5, 1.5],
);

export const DOC_BODY = poly(
  [
    [5.25, 3.75],
    [14.25, 3.75],
    [18.75, 8.25],
    [18.75, 20.25],
    [5.25, 20.25],
  ],
  [1.5, 0, 0, 1.5, 1.5],
);
export const DOC_FOLD = "M14.25 3.75 V8.25 H18.75";

export const CHAT_BUBBLE = poly(
  [
    [3.75, 3.75],
    [20.25, 3.75],
    [20.25, 17.25],
    [10.5, 17.25],
    [6, 20.25],
    [6, 17.25],
    [3.75, 17.25],
  ],
  [1.5, 1.5, 1.5, 0, 0.6, 0, 1.5],
);

export const SHIELD_D =
  "M12 3.75 L19.5 6.75 V12 C19.5 16.5 16.25 19.35 12 20.625 C7.75 19.35 4.5 16.5 4.5 12 V6.75 Z";

export const ARCHIVE_BOX: ReadonlyArray<GlyphElement> = [
  RECT(3, 3.75, 18, 3.75, 1),
  P(
    "M4.5 7.5 V18.75 C4.5 19.578 5.172 20.25 6 20.25 H18 C18.828 20.25 19.5 19.578 19.5 18.75 V7.5",
  ),
];

export const SUN_RAYS = Array.from({ length: 8 }, (_, i) => {
  const a = polar(12, 12, 6.4, i * 45);
  const b = polar(12, 12, 8.6, i * 45);
  return `M${f(a[0])} ${f(a[1])} L${f(b[0])} ${f(b[1])}`;
}).join(" ");
