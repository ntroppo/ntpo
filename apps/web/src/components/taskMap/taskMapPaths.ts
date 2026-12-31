import type { TaskMapPlace, TaskMapTask } from "@ntpo/client-runtime/state/task-map";
import type { NodeId } from "@ntpo/contracts";

export const TASK_ROW_HEIGHT = 32;
/** Where a node starts inside its column; the space before it carries lines that pass its row. */
export const TASK_NODE_INSET = 16;
const MARK_CENTER = TASK_NODE_INSET + 13;
const PASSING_LANE = 8;
const MARK_RADIUS = 9;
const STEM = 14;
const TRACK = 8;
const CORNER = 7;
const HEAD = 4;

export interface TaskMapLine {
  readonly id: string;
  readonly from: NodeId | null;
  readonly to: NodeId;
  readonly retry: boolean;
  readonly path: string;
  readonly head: string;
}

export interface TaskMapGeometry {
  readonly height: number;
  readonly rowTops: ReadonlyArray<number>;
  readonly lines: ReadonlyArray<TaskMapLine>;
}

type Point = readonly [x: number, y: number];

function roundedPath(points: ReadonlyArray<Point>): string {
  const corners = points.filter((point, index) => {
    const before = points[index - 1];
    const after = points[index + 1];
    if (!before || !after) return true;
    return !(
      (before[0] === point[0] && point[0] === after[0]) ||
      (before[1] === point[1] && point[1] === after[1])
    );
  });
  return corners
    .map(([x, y], index) => {
      const before = corners[index - 1];
      const after = corners[index + 1];
      if (!before) return `M ${x} ${y}`;
      if (!after) return `L ${x} ${y}`;
      const toward = ([px, py]: Point) => {
        const length = Math.abs(px - x) + Math.abs(py - y);
        const reach = Math.min(CORNER, length / 2) / length;
        return `${x + (px - x) * reach} ${y + (py - y) * reach}`;
      };
      return `L ${toward(before)} Q ${x} ${y} ${toward(after)}`;
    })
    .join(" ");
}

/**
 * Lines leave a node downward, cross in the space between rows, and enter from above. Tasks that
 * build on the same set share one crossing; a line that skips rows runs down beside the column.
 */
export function layoutTaskMapLines(
  tasks: ReadonlyArray<TaskMapTask>,
  places: ReadonlyMap<NodeId, TaskMapPlace>,
  columnWidth: number,
): TaskMapGeometry {
  const root: TaskMapPlace = { row: 0, column: 0 };
  const edges = tasks.flatMap((task) => {
    const to = places.get(task.id);
    if (!to) return [];
    const sources = task.before.filter((id) => places.has(id));
    const group = sources.toSorted().join(" ");
    return (sources.length === 0 ? [null] : sources).map((source) => ({
      source,
      from: (source === null ? undefined : places.get(source)) ?? root,
      to,
      group,
      task,
    }));
  });
  const lastRow = Math.max(0, ...[...places.values()].map((place) => place.row));
  const crossings = Array.from({ length: lastRow }, () => new Map<string, number>());
  const cross = (row: number, group: string) => {
    const used = crossings[row];
    if (used && !used.has(group)) used.set(group, used.size);
  };
  for (const { from, to, group } of edges) {
    const adjacent = to.row === from.row + 1;
    if (adjacent && from.column === to.column) continue;
    cross(from.row, group);
    if (!adjacent) cross(to.row - 1, group);
  }
  const rowTops = [0];
  for (const used of crossings) {
    const above = rowTops.at(-1) ?? 0;
    rowTops.push(above + TASK_ROW_HEIGHT + STEM * 2 + Math.max(0, used.size - 1) * TRACK);
  }
  const markX = (column: number) => column * columnWidth + MARK_CENTER;
  const markY = (row: number) => (rowTops[row] ?? 0) + TASK_ROW_HEIGHT / 2;
  const crossingY = (row: number, group: string) =>
    (rowTops[row] ?? 0) + TASK_ROW_HEIGHT + STEM - 4 + (crossings[row]?.get(group) ?? 0) * TRACK;
  const lines = edges.map(({ source, from, to, group, task }): TaskMapLine => {
    const startX = markX(from.column);
    const endX = markX(to.column);
    const endY = markY(to.row) - MARK_RADIUS - 3;
    const leave = crossingY(from.row, group);
    const lane = to.column * columnWidth + PASSING_LANE;
    const arrive = crossingY(to.row - 1, group);
    const between: ReadonlyArray<Point> =
      to.row === from.row + 1
        ? [
            [startX, leave],
            [endX, leave],
          ]
        : [
            [startX, leave],
            [lane, leave],
            [lane, arrive],
            [endX, arrive],
          ];
    return {
      id: `${source ?? "thread"}>${task.id}`,
      from: source,
      to: task.id,
      retry: task.retry,
      path: roundedPath([[startX, markY(from.row) + MARK_RADIUS + 3], ...between, [endX, endY]]),
      head: `M ${endX - HEAD} ${endY - HEAD} L ${endX} ${endY} L ${endX + HEAD} ${endY - HEAD}`,
    };
  });
  return { height: (rowTops.at(-1) ?? 0) + TASK_ROW_HEIGHT, rowTops, lines };
}
