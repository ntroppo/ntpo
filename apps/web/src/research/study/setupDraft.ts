import { Atom } from "effect/reactivity";
import * as Schema from "effect/Schema";
import { localDraft } from "../localDraft";
import {
  TrimmedNonEmptyString,
  ResearchBudgetUnit,
  type ResearchCoordinatorMode,
  ResearchMetricDirection,
  ResearchPlacementPolicy,
  ResearchWorkspaceMode,
} from "@ntpo/contracts";
const loopCommand = (count: number, metric: string) =>
  `node -e 'const s=Date.now(); let n=0; for(let i=0;i<${count};i++) n+=i; console.log("${metric}="+(Date.now()-s));'`;

export const timing = {
  baselineCommand: loopCommand(30000000, "elapsed_ms"),
  experimentCommand: loopCommand(10000000, "elapsed_ms"),
  followUpCommand: loopCommand(5000000, "elapsed_ms"),
};
export const initialSetup = {
  samples: "1",
  question: "",
  parent: "",
  reason: "",
  showForm: false,
  hypothesis: "",
  metricChosen: false,
  metric: "elapsed_ms",
  metricUnit: "ms",
  metricDirection: "lower_is_better" as ResearchMetricDirection,
  baselineCommand: "",
  experimentCommand: "",
  followUpCommand: "",
  allowLocal: true,
  allowSsh: false,
  sshHost: "",
  sshConfigFile: "",
  budgetUnit: "cpu_ms" as ResearchBudgetUnit,
  budgetCeiling: "60000",
  expiryMinutes: "60",
  policy: "fast-result" as ResearchPlacementPolicy,
  coordinatorMode: "local" as ResearchCoordinatorMode,
  workspaceMode: "worktree" as ResearchWorkspaceMode,
  aiRationale: "",
  aiAssumptions: [] as ReadonlyArray<string>,
};
const field = (limit: number) => Schema.String.check(Schema.isMaxLength(limit));
const localPersistedFields = Schema.decodeUnknownSync(
  Schema.Struct({
    question: field(2000),
    parent: field(512),
    reason: field(1000),
    hypothesis: field(500),
    baselineCommand: Schema.optionalKey(field(2000)),
    experimentCommand: Schema.optionalKey(field(2000)),
    followUpCommand: Schema.optionalKey(field(2000)),
    metricChosen: Schema.optionalKey(Schema.Boolean),
    metric: field(120),
    metricUnit: field(40),
    metricDirection: ResearchMetricDirection,
    workspaceMode: Schema.optionalKey(ResearchWorkspaceMode),
    budgetUnit: ResearchBudgetUnit,
    budgetCeiling: field(64),
    expiryMinutes: field(64),
    samples: Schema.String.check(Schema.isPattern(/^(?:[1-9]|1[0-9]|20)$/)),
    policy: ResearchPlacementPolicy,
    showForm: Schema.Boolean,
  }),
);
const requiredField = (limit: number) => TrimmedNonEmptyString.check(Schema.isMaxLength(limit));
const serverProposal = Schema.decodeUnknownSync(
  Schema.Struct({
    question: Schema.optionalKey(field(2000)),
    hypothesis: requiredField(500),
    metric: requiredField(120),
    metricUnit: requiredField(40),
    metricDirection: ResearchMetricDirection,
    baselineCommand: requiredField(2000),
    experimentCommand: requiredField(2000),
    followUpCommand: Schema.optionalKey(field(2000)),
    workspaceMode: Schema.optionalKey(ResearchWorkspaceMode),
    samples: Schema.optionalKey(Schema.Literals(["1", "2", "3", "5", "10"])),
    aiRationale: Schema.optionalKey(field(1500)),
    aiAssumptions: Schema.optionalKey(Schema.Array(field(300)).check(Schema.isMaxLength(8))),
  }),
);
export const parseSetupDraft = (raw: string) => ({
  ...initialSetup,
  ...localPersistedFields(JSON.parse(raw)),
});
export function parseServerSetupDraft(raw: string): Partial<typeof initialSetup> {
  const { question, ...proposal } = serverProposal(JSON.parse(raw));
  return {
    ...proposal,
    metricChosen: true,
    ...(question?.trim() ? { question: question.trim() } : {}),
    followUpCommand: proposal.followUpCommand ?? "",
    aiAssumptions: proposal.aiAssumptions ?? [],
    aiRationale: proposal.aiRationale ?? "",
  };
}
export function suggestedFields(
  fields: Partial<typeof initialSetup>,
  originalQuestion: string,
): Partial<typeof initialSetup> {
  const { question, ...rest } = fields;
  return !originalQuestion.trim() && question ? { ...rest, question } : rest;
}
export const serializeSetupDraft = (draft: typeof initialSetup) =>
  draft === initialSetup ? null : JSON.stringify(localPersistedFields(draft));

export const setupKey = (scope: string) => "setup:" + scope;
export const studyDraft = Atom.family((scope: string) =>
  localDraft(setupKey(scope), initialSetup, parseSetupDraft, serializeSetupDraft).pipe(
    Atom.withLabel("research:setup"),
  ),
);
