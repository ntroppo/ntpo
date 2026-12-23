import { useState } from "react";

// Keep unsent text in this renderer only. Never put private review text in browser storage.
const drafts = new Map<string, Map<string, string>>();
export function forgetDrafts(project?: string) {
  if (project) drafts.delete(project);
  else drafts.clear();
}
export function useReviewDraft(project: string, ...scope: string[]) {
  const key = JSON.stringify(scope);
  const [entry, update] = useState(() => ({
    project,
    key,
    value: drafts.get(project)?.get(key) ?? "",
  }));
  const value =
    entry.key === key && entry.project === project
      ? entry.value
      : (drafts.get(project)?.get(key) ?? "");
  const set = (text: string) => {
    const bucket = drafts.get(project) ?? new Map<string, string>();
    if (text) bucket.set(key, text);
    else bucket.delete(key);
    if (bucket.size) drafts.set(project, bucket);
    else drafts.delete(project);
    update({ project, key, value: text });
  };
  return [value, set] as const;
}
