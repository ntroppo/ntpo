import { readPosition, writePosition } from "../shell/readingPosition";
import { Atom } from "effect/reactivity";
import type { ResearchStudyState } from "@ntpo/contracts";
type Selection = { id: string; run?: string };
export const studyKey = (thread: string, project: string) => JSON.stringify([thread, project]);
function readSelection(key: string): Selection | null {
  try {
    const value: unknown = JSON.parse(readPosition("study:" + key) ?? "null");
    if (
      !value ||
      typeof value !== "object" ||
      !("id" in value) ||
      typeof value.id !== "string" ||
      !value.id ||
      value.id.length > 512
    )
      return null;
    return {
      id: value.id,
      ...("run" in value && typeof value.run === "string" ? { run: value.run } : {}),
    };
  } catch {
    return null;
  }
}
export function storeSelection(key: string, value: Selection | null) {
  writePosition("study:" + key, value ? JSON.stringify(value) : null);
  return value;
}
export const studySelection = Atom.family((key: string) =>
  Atom.make<Selection | null>(readSelection(key)).pipe(
    Atom.keepAlive,
    Atom.withLabel("research:selection"),
  ),
);
export function studyInfo(state: ResearchStudyState) {
  const journal = state.journal ?? [];
  const last = (...keys: string[]) => journal.findLast((item) => keys.includes(item.kind));
  return {
    title: last("title")?.text ?? state.study?.hypothesis ?? "",
    pinned: last("pin", "unpin")?.kind === "pin",
    archived: last("archive", "restore")?.kind === "archive",
    question: last("question")?.text,
    decision: last("keep", "revise", "finish", "defer"),
    branch: last("branch"),
    observed: last("observation")?.text,
  };
}

export type PanelTab = "decisions" | "evidence" | "review" | "settings";
export const studyPane = Atom.family((key: string) => {
  const value = readPosition("pane:" + key);
  return Atom.make<PanelTab>(
    value === "review" || value === "settings" || value === "evidence" ? value : "decisions",
  ).pipe(Atom.keepAlive, Atom.withLabel("research:pane"));
});
export function storePane(key: string, tab: PanelTab) {
  writePosition("pane:" + key, tab);
  return tab;
}
