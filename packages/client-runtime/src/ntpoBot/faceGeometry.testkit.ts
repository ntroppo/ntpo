import { NTPO_BOT_CREST_PATH, NTPO_BOT_CREST_STROKE_WIDTH } from "./faceHead.ts";

export interface Point {
  readonly x: number;
  readonly y: number;
}

const at = (x: number, y: number): Point => ({ x, y });

export function flattenPath(path: string): Point[][] {
  const tokens = path.match(/[A-Za-z]|-?\d*\.?\d+/g) ?? [];
  const parts: Point[][] = [];
  let index = 0;
  let current = at(0, 0);
  let start = current;
  const next = () => Number(tokens[index++]);
  const push = (point: Point) => parts.at(-1)?.push(point);
  while (index < tokens.length) {
    const command = tokens[index++] ?? "";
    const rel = command === command.toLowerCase();
    const base = rel ? current : at(0, 0);
    switch (command.toUpperCase()) {
      case "M":
        current = at(base.x + next(), base.y + next());
        start = current;
        parts.push([current]);
        break;
      case "L":
        current = at(base.x + next(), base.y + next());
        push(current);
        break;
      case "C": {
        const p0 = current;
        const p1 = at(base.x + next(), base.y + next());
        const p2 = at(base.x + next(), base.y + next());
        const p3 = at(base.x + next(), base.y + next());
        for (let step = 1; step <= 16; step += 1) {
          const t = step / 16;
          const u = 1 - t;
          push(
            at(
              u ** 3 * p0.x + 3 * u ** 2 * t * p1.x + 3 * u * t ** 2 * p2.x + t ** 3 * p3.x,
              u ** 3 * p0.y + 3 * u ** 2 * t * p1.y + 3 * u * t ** 2 * p2.y + t ** 3 * p3.y,
            ),
          );
        }
        current = p3;
        break;
      }
      case "H":
        current = at(base.x + next(), current.y);
        push(current);
        break;
      case "V":
        current = at(current.x, base.y + next());
        push(current);
        break;
      case "Z":
        current = start;
        push(current);
        break;
      default:
        break;
    }
  }
  return parts;
}

export function strokeOutline(path: string, width: number): Point[] {
  const half = width / 2;
  const outline: Point[] = [];
  for (const points of flattenPath(path)) {
    for (let index = 0; index + 1 < points.length; index += 1) {
      const start = points[index];
      const end = points[index + 1];
      if (start === undefined || end === undefined) continue;
      const length = Math.hypot(end.x - start.x, end.y - start.y);
      if (length === 0) continue;
      const normal = at(-(end.y - start.y) / length, (end.x - start.x) / length);
      for (let step = 0; step <= 20; step += 1) {
        const on = at(
          start.x + ((end.x - start.x) * step) / 20,
          start.y + ((end.y - start.y) * step) / 20,
        );
        outline.push(
          at(on.x + normal.x * half, on.y + normal.y * half),
          at(on.x - normal.x * half, on.y - normal.y * half),
        );
      }
    }
  }
  return outline;
}

const lowest = (points: ReadonlyArray<Point>, of: (point: Point) => number) =>
  points.reduce((least, point) => Math.min(least, of(point)), Infinity);

export const closest = (a: ReadonlyArray<Point>, b: ReadonlyArray<Point>) =>
  lowest(a, (point) => lowest(b, (other) => Math.hypot(point.x - other.x, point.y - other.y)));

export function crestTopRightPoints(): Point[] {
  return strokeOutline(NTPO_BOT_CREST_PATH, NTPO_BOT_CREST_STROKE_WIDTH).filter(
    (point) => point.x >= 16 && point.y <= 14,
  );
}

export const WEB_AVATAR_SIZES = [
  { circle: 20, head: 18 },
  { circle: 28, head: 24 },
  { circle: 48, head: 40 },
  { circle: 72, head: 60 },
] as const;

export const inAvatar = (point: Point, circle: number, head: number): Point =>
  at((circle - head) / 2 + (point.x * head) / 32, (circle - head) / 2 + (point.y * head) / 32);
