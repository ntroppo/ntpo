import {
  ResearchMetricDirection,
  ResearchWorkspaceMode,
  type ResearchStudyState,
} from "@ntpo/contracts";
import * as Schema from "effect/Schema";
import { initialSetup } from "./setupDraft";
import { studyInfo } from "./studyNavigation";

const field = (size: number) => Schema.String.check(Schema.isMaxLength(size));
const plan = Schema.Struct({
  version: Schema.Literal(1),
  question: field(2000),
  hypothesis: field(500),
  metric: field(120),
  metricUnit: field(40),
  metricDirection: ResearchMetricDirection,
  workspaceMode: Schema.optionalKey(ResearchWorkspaceMode),
  samples: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 }))),
});
// Older v1 exports carried all three command fields. Accept that format for
// compatibility, but never copy its commands into a new draft.
const legacyPlan = Schema.Struct({
  ...plan.fields,
  baselineCommand: field(2000),
  experimentCommand: field(2000),
  followUpCommand: Schema.NullOr(field(2000)),
});
const decode = Schema.decodeUnknownSync(plan);
const decodeImport = Schema.decodeUnknownSync(Schema.Union([plan, legacyPlan]));
const start = "# NTPO · Research snapshot\n\n```json\n";
export function snapshot(state: ResearchStudyState) {
  const study = state.study;
  if (!study) throw new Error("No study");
  const info = studyInfo(state);
  const data = decode({
    version: 1,
    question: info.question ?? "",
    hypothesis: study.hypothesis,
    metric: study.metric,
    metricUnit: study.metricUnit,
    metricDirection: study.metricDirection,
    ...(study.workspaceMode ? { workspaceMode: study.workspaceMode } : {}),
    ...(study.samples ? { samples: study.samples } : {}),
  });
  const evidence = {
    studyId: study.studyId,
    reportId: study.reportId,
    entries: state.journal ?? [],
    runs: state.runs.map(
      ({
        runId,
        startedAt,
        status,
        targetId,
        conditionLabel,
        baselineValue,
        conditionValue,
        checks,
      }) => ({
        runId,
        startedAt,
        status,
        targetId,
        conditionLabel,
        baselineValue,
        conditionValue,
        checks,
      }),
    ),
  };
  return (
    start +
    JSON.stringify(data, null, 2) +
    "\n```\n\n## Evidence\n\n```json\n" +
    JSON.stringify(evidence, null, 2) +
    "\n```\n"
  );
}

export function restoreSnapshot(text: string) {
  if (!text.startsWith(start)) throw new Error("Not a study snapshot");
  const end = text.indexOf("\n```", start.length);
  if (end < 0) throw new Error("Incomplete snapshot");
  const parsed = decodeImport(JSON.parse(text.slice(start.length, end)), {
    onExcessProperty: "error",
  });
  const samples = String(parsed.samples ?? initialSetup.samples);
  return {
    ...initialSetup,
    showForm: true,
    question: parsed.question,
    hypothesis: parsed.hypothesis,
    metric: parsed.metric,
    metricChosen: true,
    metricUnit: parsed.metricUnit,
    metricDirection: parsed.metricDirection,
    workspaceMode: parsed.workspaceMode ?? initialSetup.workspaceMode,
    samples,
  };
}
