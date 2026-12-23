export type TerminalLayoutId =
  | "single"
  | "split-2-h"
  | "split-2-v"
  | "split-3-h"
  | "split-1-2"
  | "split-2-1"
  | "grid-2x2"
  | "grid-3-2"
  | "grid-3x2";

export interface LayoutRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface TerminalLayoutPreset {
  readonly id: TerminalLayoutId;
  readonly label: string;
  readonly koLabel: string;
  readonly slots: number;
  readonly gridClass: string;
  readonly slotClasses: readonly string[];
  /** Normalized 0..100 rects for both mini-icon rendering and 2D Alt+Arrow navigation. */
  readonly rects: readonly LayoutRect[];
}

const SINGLE_PRESET: TerminalLayoutPreset = {
  id: "single",
  label: "Single pane",
  koLabel: "단일 창",
  slots: 1,
  gridClass: "grid-cols-1 grid-rows-1",
  slotClasses: [""],
  rects: [{ x: 0, y: 0, w: 100, h: 100 }],
};

export const TERMINAL_LAYOUT_PRESETS: readonly TerminalLayoutPreset[] = [
  SINGLE_PRESET,
  {
    id: "split-2-h",
    label: "2 columns",
    koLabel: "좌우 2분할",
    slots: 2,
    gridClass: "grid-cols-2 grid-rows-1",
    slotClasses: ["", ""],
    rects: [
      { x: 0, y: 0, w: 48, h: 100 },
      { x: 52, y: 0, w: 48, h: 100 },
    ],
  },
  {
    id: "split-2-v",
    label: "2 rows",
    koLabel: "상하 2분할",
    slots: 2,
    gridClass: "grid-cols-1 grid-rows-2",
    slotClasses: ["", ""],
    rects: [
      { x: 0, y: 0, w: 100, h: 48 },
      { x: 0, y: 52, w: 100, h: 48 },
    ],
  },
  {
    id: "split-3-h",
    label: "3 columns",
    koLabel: "3열 분할",
    slots: 3,
    gridClass: "grid-cols-3 grid-rows-1",
    slotClasses: ["", "", ""],
    rects: [
      { x: 0, y: 0, w: 31, h: 100 },
      { x: 34.5, y: 0, w: 31, h: 100 },
      { x: 69, y: 0, w: 31, h: 100 },
    ],
  },
  {
    id: "split-1-2",
    label: "1 left, 2 right",
    koLabel: "좌 1 · 우 2",
    slots: 3,
    gridClass: "grid-cols-2 grid-rows-2",
    slotClasses: ["row-span-2", "", ""],
    rects: [
      { x: 0, y: 0, w: 48, h: 100 },
      { x: 52, y: 0, w: 48, h: 48 },
      { x: 52, y: 52, w: 48, h: 48 },
    ],
  },
  {
    id: "split-2-1",
    label: "2 top, 1 bottom",
    koLabel: "상 2 · 하 1",
    slots: 3,
    gridClass: "grid-cols-2 grid-rows-2",
    slotClasses: ["", "", "col-span-2"],
    rects: [
      { x: 0, y: 0, w: 48, h: 48 },
      { x: 52, y: 0, w: 48, h: 48 },
      { x: 0, y: 52, w: 100, h: 48 },
    ],
  },
  {
    id: "grid-2x2",
    label: "2 × 2 grid",
    koLabel: "4분할",
    slots: 4,
    gridClass: "grid-cols-2 grid-rows-2",
    slotClasses: ["", "", "", ""],
    rects: [
      { x: 0, y: 0, w: 48, h: 48 },
      { x: 52, y: 0, w: 48, h: 48 },
      { x: 0, y: 52, w: 48, h: 48 },
      { x: 52, y: 52, w: 48, h: 48 },
    ],
  },
  {
    id: "grid-3-2",
    label: "3 top, 2 bottom",
    koLabel: "5분할",
    slots: 5,
    gridClass: "grid-cols-6 grid-rows-2",
    slotClasses: ["col-span-2", "col-span-2", "col-span-2", "col-span-3", "col-span-3"],
    rects: [
      { x: 0, y: 0, w: 31, h: 48 },
      { x: 34.5, y: 0, w: 31, h: 48 },
      { x: 69, y: 0, w: 31, h: 48 },
      { x: 0, y: 52, w: 48, h: 48 },
      { x: 52, y: 52, w: 48, h: 48 },
    ],
  },
  {
    id: "grid-3x2",
    label: "3 × 2 grid",
    koLabel: "6분할",
    slots: 6,
    gridClass: "grid-cols-3 grid-rows-2",
    slotClasses: ["", "", "", "", "", ""],
    rects: [
      { x: 0, y: 0, w: 31, h: 48 },
      { x: 34.5, y: 0, w: 31, h: 48 },
      { x: 69, y: 0, w: 31, h: 48 },
      { x: 0, y: 52, w: 31, h: 48 },
      { x: 34.5, y: 52, w: 31, h: 48 },
      { x: 69, y: 52, w: 31, h: 48 },
    ],
  },
];

export function getTerminalLayoutPreset(id: TerminalLayoutId): TerminalLayoutPreset {
  return TERMINAL_LAYOUT_PRESETS.find((preset) => preset.id === id) ?? SINGLE_PRESET;
}

export function splitRightLayout(current: TerminalLayoutId): TerminalLayoutId {
  switch (current) {
    case "single":
      return "split-2-h";
    case "split-2-h":
      return "split-3-h";
    case "split-2-v":
      return "grid-2x2";
    case "split-1-2":
    case "split-2-1":
      return "grid-2x2";
    case "grid-2x2":
      return "grid-3x2";
    default:
      return current;
  }
}

export function splitDownLayout(current: TerminalLayoutId): TerminalLayoutId {
  switch (current) {
    case "single":
      return "split-2-v";
    case "split-2-h":
      return "split-1-2";
    case "split-3-h":
      return "grid-3x2";
    case "split-1-2":
    case "split-2-1":
      return "grid-2x2";
    case "grid-2x2":
      return "grid-3x2";
    default:
      return current;
  }
}

export function reconcileTerminalSlots(
  slotCount: number,
  currentSlots: readonly (string | null)[],
  tabIds: readonly string[],
  activeTabId: string | undefined,
): (string | null)[] {
  const valid = new Set(tabIds);
  const used = new Set<string>();
  const next: (string | null)[] = [];

  for (let i = 0; i < slotCount; i++) {
    const id = currentSlots[i] ?? null;
    if (id && valid.has(id) && !used.has(id)) {
      next.push(id);
      used.add(id);
    } else {
      next.push(null);
    }
  }

  if (activeTabId && valid.has(activeTabId) && !used.has(activeTabId)) {
    const emptyIdx = next.indexOf(null);
    const targetIdx = emptyIdx >= 0 ? emptyIdx : 0;
    const evicted = next[targetIdx];
    if (evicted) used.delete(evicted);
    next[targetIdx] = activeTabId;
    used.add(activeTabId);
  }

  for (const id of tabIds) {
    if (used.has(id)) continue;
    const emptyIdx = next.indexOf(null);
    if (emptyIdx === -1) break;
    next[emptyIdx] = id;
    used.add(id);
  }

  return next;
}

export function moveFocusBetweenSlots(
  presetId: TerminalLayoutId,
  focusedSlot: number,
  direction: "left" | "right" | "up" | "down",
): number {
  const { rects } = getTerminalLayoutPreset(presetId);
  const origin = rects[focusedSlot];
  if (!origin) return 0;
  const ox = origin.x + origin.w / 2;
  const oy = origin.y + origin.h / 2;

  let bestIndex = focusedSlot;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let i = 0; i < rects.length; i++) {
    if (i === focusedSlot) continue;
    const candidate = rects[i];
    if (!candidate) continue;
    const cx = candidate.x + candidate.w / 2;
    const cy = candidate.y + candidate.h / 2;
    const dx = cx - ox;
    const dy = cy - oy;

    const inDirection =
      (direction === "left" && dx < -1) ||
      (direction === "right" && dx > 1) ||
      (direction === "up" && dy < -1) ||
      (direction === "down" && dy > 1);
    if (!inDirection) continue;

    const primary = direction === "left" || direction === "right" ? Math.abs(dx) : Math.abs(dy);
    const secondary = direction === "left" || direction === "right" ? Math.abs(dy) : Math.abs(dx);
    const score = primary + secondary * 2;
    if (score < bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }

  return bestIndex;
}
