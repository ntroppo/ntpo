import { getResearchLocale, setResearchLocale } from "../i18n";
import { type ExperimentMemoryInput, useExperimentMemoryStore } from "./experimentMemoryStore";

function clearMemories() {
  useExperimentMemoryStore.setState({ entries: [], autoInjectByProject: {}, saveError: false });
  localStorage.removeItem("ntpo.experimentMemory.v1");
}

/** Starts one test in Korean with exactly the given memories, saved oldest first. */
export function experimentMemoryScope(
  entries: ReadonlyArray<
    Partial<ExperimentMemoryInput> & Pick<ExperimentMemoryInput, "title">
  > = [],
): Disposable {
  const locale = getResearchLocale();
  setResearchLocale("ko");
  clearMemories();
  for (const entry of entries)
    useExperimentMemoryStore
      .getState()
      .addEntry({ projectKey: "mine", verdict: "success", doNotRetry: false, ...entry });
  return {
    [Symbol.dispose]() {
      clearMemories();
      setResearchLocale(locale);
    },
  };
}
