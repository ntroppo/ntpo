export interface FlowRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface FlowPath {
  readonly line: string;
  readonly head: string;
  readonly label?: { readonly x: number; readonly y: number };
}

const HEAD = 4;
const GUTTER = 12;
const CORNER = 6;
const LOOP_DEPTH = 34;

const centerX = (rect: FlowRect) => (rect.left + rect.right) / 2;
const centerY = (rect: FlowRect) => (rect.top + rect.bottom) / 2;

const headRight = (x: number, y: number) =>
  `M ${x - HEAD} ${y - HEAD} L ${x} ${y} L ${x - HEAD} ${y + HEAD}`;
const headDown = (x: number, y: number) =>
  `M ${x - HEAD} ${y - HEAD} L ${x} ${y} L ${x + HEAD} ${y - HEAD}`;
const headUp = (x: number, y: number) =>
  `M ${x - HEAD} ${y + HEAD} L ${x} ${y} L ${x + HEAD} ${y + HEAD}`;
const headLeft = (x: number, y: number) =>
  `M ${x + HEAD} ${y - HEAD} L ${x} ${y} L ${x + HEAD} ${y + HEAD}`;

/** The card positions decide the direction, so one drawing follows every responsive layout. */
export function forwardPath(from: FlowRect, to: FlowRect, adjacent: boolean): FlowPath {
  if (to.left >= from.right) {
    const y1 = centerY(from);
    const y2 = centerY(to);
    const middle = (from.right + to.left) / 2;
    return {
      line: `M ${from.right} ${y1} C ${middle} ${y1}, ${middle} ${y2}, ${to.left} ${y2}`,
      head: headRight(to.left, y2),
    };
  }
  const x1 = centerX(from);
  if (adjacent) {
    const x2 = centerX(to);
    const middle = (from.bottom + to.top) / 2;
    return {
      line: `M ${x1} ${from.bottom} C ${x1} ${middle}, ${x2} ${middle}, ${x2} ${to.top}`,
      head: headDown(x2, to.top),
    };
  }
  // Cards of another branch lie in between, so the line runs beside them.
  const turn = from.bottom + GUTTER;
  const gutter = to.left - GUTTER;
  const y2 = centerY(to);
  return {
    line:
      `M ${x1} ${from.bottom} V ${turn - CORNER} Q ${x1} ${turn}, ${x1 - CORNER} ${turn} ` +
      `H ${gutter + CORNER} Q ${gutter} ${turn}, ${gutter} ${turn + CORNER} ` +
      `V ${y2 - CORNER} Q ${gutter} ${y2}, ${gutter + CORNER} ${y2} H ${to.left}`,
    head: headRight(to.left, y2),
  };
}

/** The way back from a review to its run, drawn below the pair or beside a stacked pair. */
export function returnPath(review: FlowRect, run: FlowRect): FlowPath {
  if (review.left >= run.right) {
    const x1 = centerX(review);
    const x2 = centerX(run);
    const depth = Math.max(review.bottom, run.bottom) + LOOP_DEPTH;
    return {
      line: `M ${x1} ${review.bottom} C ${x1} ${depth}, ${x2} ${depth}, ${x2} ${run.bottom}`,
      head: headUp(x2, run.bottom),
      label: { x: (x1 + x2) / 2, y: depth + 4 },
    };
  }
  const y1 = centerY(review);
  const y2 = centerY(run);
  const side = Math.max(review.right, run.right) + GUTTER * 2;
  return {
    line: `M ${review.right} ${y1} C ${side} ${y1}, ${side} ${y2}, ${run.right} ${y2}`,
    head: headLeft(run.right, y2),
  };
}
