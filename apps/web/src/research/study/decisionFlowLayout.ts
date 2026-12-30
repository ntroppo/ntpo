import type { DecisionFlowNode } from "./decisionFlowModel";

export interface FlowPlacement {
  readonly node: DecisionFlowNode;
  /** Column and rows of the left-to-right layout, counted from 1. */
  readonly column: number;
  readonly row: number;
  readonly rowSpan: number;
  /** Row of the top-to-bottom layout, where a review shares the row of its run. */
  readonly line: number;
}

/** Places a card tree so that no two cards share a cell in either reading direction. */
export function placeDecisionFlow(nodes: ReadonlyArray<DecisionFlowNode>): FlowPlacement[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const childrenOf = (node: DecisionFlowNode) =>
    node.downstreamIds
      .flatMap((id) => byId.get(id) ?? [])
      .toSorted((a, b) => Number(b.kind === "review") - Number(a.kind === "review"));
  const placed: FlowPlacement[] = [];
  const seen = new Set<string>();
  let nextRow = 1;
  let line = 0;
  const visit = (node: DecisionFlowNode, column: number): number => {
    if (seen.has(node.id)) return 0;
    seen.add(node.id);
    if (node.kind !== "review") line += 1;
    const at = placed.length;
    const own = { node, column, row: nextRow, rowSpan: 1, line };
    placed.push(own);
    let span = 0;
    for (const child of childrenOf(node)) span += visit(child, column + 1);
    if (span === 0) {
      nextRow += 1;
      return 1;
    }
    placed[at] = { ...own, rowSpan: span };
    return span;
  };
  for (const node of nodes) if (node.upstreamIds.length === 0) visit(node, 1);
  return placed;
}
