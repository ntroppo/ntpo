import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import type { EnvironmentId, ProjectId, ScopedThreadRef } from "@ntpo/contracts";
import { scopedThreadKey } from "@ntpo/client-runtime/environment";
import { studyKey, studySelection } from "../study/studyNavigation";
import { useChosenWorkspaceView } from "./workspaceView";

// Use the titles already loaded by the project list. Opening a tab must not
// start a second set of server reads or persist report text in tab settings.
export const reportTitles = Atom.make<ReadonlyMap<string, string>>(new Map()).pipe(
  Atom.keepAlive,
  Atom.withLabel("research:report-titles"),
);
const noSelection = Atom.make(null);

export function reportKey(environmentId: EnvironmentId, projectId: ProjectId, id: string) {
  return JSON.stringify([environmentId, projectId, id]);
}

export function useReportKey(ref: ScopedThreadRef | null, projectId: ProjectId | undefined) {
  const key = ref ? scopedThreadKey(ref) : "";
  const view = useChosenWorkspaceView(key);
  const selected = useAtomValue(
    view === "report" && projectId ? studySelection(studyKey(key, projectId)) : noSelection,
    (selection) => selection?.id,
  );
  return selected && ref && projectId ? reportKey(ref.environmentId, projectId, selected) : null;
}

// Keep only tab identities in this window. Report content is loaded through projects.resume.
export type ArchiveTab = { id: string; title: string };
export const archiveTabs = Atom.make<readonly ArchiveTab[]>([]).pipe(
  Atom.keepAlive,
  Atom.withLabel("research:archive-tabs"),
);
