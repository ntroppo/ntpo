import type { ExperimentMemoryDraft, ExperimentVerdict } from "./experimentMemoryModel";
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
  verdict: "success",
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

/** The store trims the text and drops blank optional fields. */
export const memoryInputFrom = (
  values: MemoryFormValues,
  source: Pick<ExperimentMemoryInput, "projectKey" | "threadId">,
): ExperimentMemoryInput => ({
  ...values,
  ...source,
  doNotRetry: values.verdict === "failure" && values.doNotRetry,
});
