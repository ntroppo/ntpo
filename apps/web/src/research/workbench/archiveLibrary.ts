import * as Schema from "effect/Schema";
import { useLocalStorage, writeLocalStorageValue } from "~/hooks/useLocalStorage";
import type { EnvironmentProject } from "@ntpo/client-runtime/state/models";
import type { reportItems } from "./ReportPicker";
import { tr } from "./translations";

const projectKey = (p: EnvironmentProject) => JSON.stringify([p.environmentId, p.id]);

export type Report = ReturnType<typeof reportItems>[number];
const Folder = Schema.Struct({ key: Schema.String, title: Schema.String });
export type Folder = typeof Folder.Type;
const Preferences = Schema.Struct({
  assignments: Schema.Record(Schema.String, Folder),
  stars: Schema.Array(Schema.String),
  recent: Schema.Array(Schema.String),
  collapsed: Schema.Array(Schema.String),
  list: Schema.Boolean,
});
type Preferences = typeof Preferences.Type;
const defaults: Preferences = {
  assignments: {},
  stars: [],
  recent: [],
  collapsed: [],
  list: false,
};
const key = "ntpo:report-library:v1";
export function useLibrary() {
  return useLocalStorage(key, defaults, Preferences);
}

// Classification is a presentation preference. Never relink the underlying study,
// which would change the scope of citations, questions and agent handoffs.
export function classify(ids: readonly string[], folder: Folder) {
  writeLocalStorageValue(
    key,
    (prefs: Preferences) => {
      const assignments = { ...prefs.assignments };
      for (const id of ids) assignments[id] = folder;
      return { ...prefs, assignments, collapsed: prefs.collapsed.filter((k) => k !== folder.key) };
    },
    defaults,
    Preferences,
  );
}
export const unfiled = (): Folder => ({ key: "unfiled", title: tr("미분류") });
export function libraryFolders(
  reports: readonly Report[],
  projects: readonly EnvironmentProject[],
  prefs: Preferences,
) {
  const options = new Map<string, Folder>();
  const available = projects.filter((p) => !p.isScratch);
  const titles = new Set<string>(),
    duplicates = new Set<string>();
  for (const p of available) {
    if (titles.has(p.title)) duplicates.add(p.title);
    titles.add(p.title);
  }
  for (const p of available) {
    const id = projectKey(p);
    options.set(id, {
      key: id,
      title: duplicates.has(p.title) ? p.title + " · " + p.workspaceRoot : p.title,
    });
  }
  const byId = new Map<string, Folder>();
  for (const { project: p } of reports) {
    let folder = unfiled();
    const assigned = Object.hasOwn(prefs.assignments, p.id) ? prefs.assignments[p.id] : undefined;
    if (p.sample) folder = { key: "samples", title: tr("예제") };
    else if (assigned) {
      if (assigned.key !== "unfiled") folder = options.get(assigned.key) ?? assigned;
    } else if (p.linkedProjectId) {
      const matches = available.filter(
        (x) =>
          x.id === p.linkedProjectId &&
          (!p.linkedEnvironmentId || p.linkedEnvironmentId === x.environmentId),
      );
      const match = matches.length === 1 ? matches[0] : undefined;
      folder = match
        ? (options.get(projectKey(match)) ?? folder)
        : {
            key: JSON.stringify([p.linkedEnvironmentId, p.linkedProjectId]),
            title: p.linkedProjectId,
          };
    }
    byId.set(p.id, folder);
    if (!p.sample && folder.key !== "unfiled") options.set(folder.key, folder);
  }
  options.set("unfiled", unfiled());
  return { byId, options: [...options.values()] };
}
