import { LOGO_COLUMNS, LOGO_DOT_SIZES, LOGO_DOT_TONES, LOGO_ROWS } from "./ntpoLogoDots";

type Point = readonly [x: number, y: number];

const BEATS = 4;
const BEAT_MS = 600;
/** How long the last stroke's trail takes to fade, in beats. */
const TRAIL_BEATS = 2.4;
/** Room around the logo for dots that move aside, in dots. */
const MARGIN = 5;
const SETTLED = 0.004;

// The mark is a 4/4 conducting figure: down, left, right, up. These are the strokes' centre lines.
const STROKES: ReadonlyArray<ReadonlyArray<Point>> = [
  [
    [23.5, 0],
    [23, 18],
    [23.5, 28],
    [23.5, 42.5],
  ],
  [
    [23.5, 42.5],
    [19, 39.5],
    [13, 36.5],
    [7, 33],
    [2.5, 28.5],
    [1, 24.5],
    [3, 21.5],
    [6, 20.7],
  ],
  [
    [6, 20.7],
    [10, 21.5],
    [16, 24.5],
    [24, 28.8],
    [31, 31.8],
    [37, 33],
    [43, 31.5],
    [47, 27.5],
    [49.3, 20.5],
  ],
  [
    [49.3, 20.5],
    [46, 23.7],
    [40, 25.8],
    [35, 25],
    [31, 21],
    [28.5, 16],
    [27, 10],
    [25.6, 1],
  ],
];

interface Dot {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly tone: number;
  /** When the baton passes this dot, in beats from the downbeat. */
  readonly beat: number;
}

function strokePoints(stroke: ReadonlyArray<Point>, index: number) {
  const parts = stroke.slice(1).map((to, i) => {
    const from = stroke[i] ?? to;
    return { from, to, length: Math.hypot(to[0] - from[0], to[1] - from[1]) };
  });
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  let before = 0;
  return parts.flatMap(({ from, to, length }) => {
    const start = before;
    before += length;
    return Array.from({ length: Math.ceil(length * 2) }, (_, step) => {
      const along = step / 2 / length;
      return {
        x: from[0] + (to[0] - from[0]) * along,
        y: from[1] + (to[1] - from[1]) * along,
        beat: index + (start + step / 2) / total,
      };
    });
  });
}

function buildDots(): ReadonlyArray<Dot> {
  const [stem = [], ...ribbon] = STROKES.map(strokePoints);
  const ribbonPoints = ribbon.flat();
  return LOGO_ROWS.flatMap((row, rowIndex) =>
    [...row].flatMap((cell, column) => {
      if (cell === ".") return [];
      const level = Number(cell) - 1;
      const toneIndex = Math.floor(level / LOGO_DOT_SIZES.length);
      const x = column + 0.5;
      const y = rowIndex + 0.5;
      // Only the front ribbon uses the last tone, so the stem behind it keeps the first beat.
      const points = toneIndex < LOGO_DOT_TONES.length - 1 ? stem : ribbonPoints;
      let beat = 0;
      let nearest = Infinity;
      for (const point of points) {
        const distance = Math.hypot(point.x - x, point.y - y);
        if (distance < nearest) {
          nearest = distance;
          beat = point.beat;
        }
      }
      return [
        {
          x,
          y,
          radius: (LOGO_DOT_SIZES[level % LOGO_DOT_SIZES.length] ?? 0) / 2,
          tone: LOGO_DOT_TONES[toneIndex] ?? 1,
          beat,
        },
      ];
    }),
  );
}

let dots: ReadonlyArray<Dot> | undefined;
let openingBarPlayed = false;

/** Slows a little at every turn, like a hand changing direction. */
function batonPosition(beats: number) {
  const whole = Math.floor(beats);
  const part = beats - whole;
  return whole + 0.55 * part + 0.45 * part * part * (3 - 2 * part);
}

function batonGlow(age: number) {
  if (age >= 0) return Math.exp(-age / 0.6);
  return age > -0.09 ? 1 + age / 0.09 : 0;
}

/**
 * Moves the logo's dots aside for the pointer at once while a light follows it a beat late, and
 * draws one conducted bar the first time the logo appears. Frames stop as soon as all is at rest.
 */
export function attachLogoMotion(root: HTMLDivElement) {
  const still = root.querySelector("svg");
  const canvas = root.querySelector("canvas");
  const context = canvas?.getContext("2d");
  if (!still || !canvas || !context) return;

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const parts = (dots ??= buildDots()).map((dot) => ({ dot, dx: 0, dy: 0 }));
  let frame = 0;
  let last = 0;
  let pointer: { x: number; y: number } | null = null;
  let light: { x: number; y: number } | null = null;
  let lightLevel = 0;
  let dim = 0;
  let bar: { start: number | null } | null = null;

  const rest = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    canvas.hidden = true;
    still.style.visibility = "";
    delete root.dataset.moving;
  };

  const draw = (now: number) => {
    const seconds = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    let settling = false;
    const approach = (value: number, target: number, rate: number) => {
      const next = value + (target - value) * Math.min(1, seconds * rate);
      if (Math.abs(target - next) <= SETTLED) return target;
      settling = true;
      return next;
    };

    let beats = 0;
    if (bar) {
      openingBarPlayed = true;
      bar.start ??= now;
      beats = (now - bar.start) / BEAT_MS;
      if (beats > BEATS + TRAIL_BEATS) bar = null;
      else settling = true;
    }
    const baton = bar ? batonPosition(beats) : null;
    lightLevel = approach(lightLevel, pointer ? 1 : 0, 5);
    const dimmed = pointer !== null || (bar !== null && beats < BEATS);
    dim = approach(dim, dimmed ? 1 : 0, dimmed ? 6 : 3);
    if (pointer) {
      light ??= { ...pointer };
      const dx = pointer.x - light.x;
      const dy = pointer.y - light.y;
      const distance = Math.hypot(dx, dy);
      if (distance > 0.05) {
        const step = Math.min(distance, Math.min(distance * 3.2, 20) * seconds);
        light.x += (dx / distance) * step;
        light.y += (dy / distance) * step;
        settling = true;
      }
    } else if (lightLevel === 0) {
      light = null;
    }

    const ratio = canvas.width / (LOGO_COLUMNS + MARGIN * 2);
    context.setTransform(ratio, 0, 0, ratio, MARGIN * ratio, MARGIN * ratio);
    context.clearRect(-MARGIN, -MARGIN, LOGO_COLUMNS + MARGIN * 2, LOGO_ROWS.length + MARGIN * 2);
    context.fillStyle = getComputedStyle(root).color;
    for (const part of parts) {
      const { dot } = part;
      let glow = baton === null ? 0 : batonGlow(baton - dot.beat);
      if (light) {
        const squared = (dot.x - light.x) ** 2 + (dot.y - light.y) ** 2;
        glow = Math.max(glow, lightLevel * Math.exp(-squared / 90));
      }
      let targetX = 0;
      let targetY = 0;
      if (pointer) {
        const dx = dot.x - pointer.x;
        const dy = dot.y - pointer.y;
        const distance = Math.hypot(dx, dy) || 1;
        const push = (4 * Math.exp(-(distance * distance) / 42)) / distance;
        targetX = dx * push;
        targetY = dy * push;
      }
      part.dx = approach(part.dx, targetX, 7);
      part.dy = approach(part.dy, targetY, 7);
      context.globalAlpha = Math.min(1, dot.tone * (1 - dim * 0.5) + glow * 0.8);
      context.beginPath();
      const radius = Math.min(0.62, dot.radius * (1 + glow * 0.4));
      context.arc(dot.x + part.dx, dot.y + part.dy, radius, 0, Math.PI * 2);
      context.fill();
    }

    if (settling) frame = requestAnimationFrame(draw);
    else if (pointer) frame = 0;
    else rest();
  };

  const wake = () => {
    if (frame) return;
    if (canvas.hidden) {
      const scale = root.clientWidth / LOGO_COLUMNS;
      const width = (LOGO_COLUMNS + MARGIN * 2) * scale;
      const height = (LOGO_ROWS.length + MARGIN * 2) * scale;
      const offset = `${-MARGIN * scale}px`;
      Object.assign(canvas.style, {
        left: offset,
        top: offset,
        width: `${width}px`,
        height: `${height}px`,
      });
      canvas.width = Math.round(width * window.devicePixelRatio);
      canvas.height = Math.round(height * window.devicePixelRatio);
      canvas.hidden = false;
      still.style.visibility = "hidden";
      root.dataset.moving = "";
    }
    last = performance.now();
    frame = requestAnimationFrame(draw);
  };

  const onMove = (event: PointerEvent) => {
    if (reducedMotion.matches) return;
    const box = root.getBoundingClientRect();
    const dot = box.width / LOGO_COLUMNS;
    pointer = { x: (event.clientX - box.left) / dot, y: (event.clientY - box.top) / dot };
    wake();
  };
  const onLeave = () => {
    if (!pointer) return;
    pointer = null;
    wake();
  };
  root.addEventListener("pointermove", onMove);
  root.addEventListener("pointerleave", onLeave);
  if (!openingBarPlayed && !reducedMotion.matches) {
    bar = { start: null };
    wake();
  }

  return () => {
    root.removeEventListener("pointermove", onMove);
    root.removeEventListener("pointerleave", onLeave);
    rest();
  };
}
