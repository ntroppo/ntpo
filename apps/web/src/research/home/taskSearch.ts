import { runMachine } from "./studyActivity";
import type { HomeStudy } from "./useHomeStudies";

// An explicit run ID takes precedence over a broad project or journal match.
export function taskMatch({ project, state }: HomeStudy, host: string, needle: string) {
  if (!needle) return {};
  const includes = (value?: string | null) => value?.toLowerCase().includes(needle);
  const exact = state.runs.find((r) => r.runId?.toLowerCase() === needle);
  if (exact) return { run: exact };
  if (
    [
      project.title,
      project.environmentId,
      host,
      state.study?.hypothesis,
      state.study?.metric,
      state.study?.metricUnit,
      state.study?.reportId,
      state.study?.studyId,
    ].some(includes) ||
    state.questions.some((q) => includes(q.question))
  )
    return {};
  const note = state.journal?.findLast((e) => includes(e.text) || includes(e.source));
  if (note) return { run: note.runId ? state.runs.find((r) => r.runId === note.runId) : undefined };
  const run = state.runs.find((r) =>
    [r.targetId, r.conditionLabel, r.runId, runMachine(state, r)].some(includes),
  );
  return run ? { run } : null;
}
