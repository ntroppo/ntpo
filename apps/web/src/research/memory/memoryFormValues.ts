import type {
  ExperimentMemoryDraft,
  ExperimentMemoryEntry,
  ExperimentVerdict,
} from "./experimentMemoryModel";
import type { ExperimentMemoryInput } from "./experimentMemoryStore";

export interface MemoryFormValues {
  readonly verdict: ExperimentVerdict;
  readonly doNotRetry: boolean;
  readonly title: string;
  readonly hypothesis: string;
  readonly change: string;
  readonly result: string;
  readonly lesson: string;
  readonly serverLabel: string;
}

const EMPTY_FORM: MemoryFormValues = {
  verdict: "hold",
  doNotRetry: false,
  title: "",
  hypothesis: "",
  change: "",
  result: "",
  lesson: "",
  serverLabel: "",
};

export const memoryFormValues = (draft?: ExperimentMemoryDraft | null): MemoryFormValues => ({
  ...EMPTY_FORM,
  ...draft,
});

/** Picks the fields one by one, so an entry's ID and revision never ride along into a save. */
export const memoryFormValuesOf = (entry: ExperimentMemoryEntry): MemoryFormValues => ({
  verdict: entry.verdict,
  doNotRetry: entry.doNotRetry,
  title: entry.title,
  hypothesis: entry.hypothesis ?? "",
  change: entry.change ?? "",
  result: entry.result ?? "",
  lesson: entry.lesson ?? "",
  serverLabel: entry.serverLabel ?? "",
});

/** The store trims the text and drops blank optional fields. */
export const memoryInputFrom = (
  values: MemoryFormValues,
  source: Pick<ExperimentMemoryInput, "projectKey" | "threadId">,
): ExperimentMemoryInput => ({
  ...values,
  ...source,
  doNotRetry: values.verdict === "failure" && values.doNotRetry,
});
