import type {
  OrchestrationV2ThreadProjection,
  ResearchStudyState,
  ScopedThreadRef,
  ProjectId,
} from "@ntpo/contracts";
import { parseInterview } from "./parseInterview";

export const nextExperimentQuestion = (ko: boolean) =>
  ko ? "어떤 실험을 다음으로 진행할까요?" : "Which experiment should we plan next?";

// Each new run can publish a new revision of the same report. The service
// orders runs newest first, including unfinished attempts.
function record(state: ResearchStudyState, ko: boolean) {
  const study = state.study;
  const reportId = state.latestReportId ?? study?.reportId;
  if (!study || !reportId) return null;
  const run = state.runs[0];
  const ids = [study.studyId, reportId];
  if (run && run.studyId === study.studyId) ids.push(run.runId);
  return (ko ? "연구 기록 · " : "Study record · ") + ids.join(" / ");
}

export function nextExperimentRequest(state: ResearchStudyState, ko: boolean) {
  const request = ko
    ? "다음 실험 후보를 제안해 주세요."
    : "Suggest options for the next experiment.";
  return [request, record(state, ko)].filter(Boolean).join("\n");
}

export function nextExperimentChoice(option: { number: number; title: string }, ko: boolean) {
  return ko
    ? `${option.number}번 ‘${option.title}’ 설계 초안을 작성해 주세요. 실행은 별도로 승인할게요.`
    : `Draft a design for option ${option.number}, “${option.title}”. I’ll approve the run separately.`;
}

// A turn can contain progress messages before the final assistant response.
// Match the originating user message, never a question from an earlier turn.
export function experimentRequestInTurn(
  projection: OrchestrationV2ThreadProjection,
  thread: ScopedThreadRef,
) {
  const { messages, runs } = projection;
  const reply = messages.at(-1);
  const user = messages.findLast((message) => message.role === "user");
  if (
    !user ||
    !reply ||
    reply.role !== "assistant" ||
    reply.streaming ||
    user.streaming ||
    user.threadId !== thread.threadId ||
    reply.threadId !== thread.threadId ||
    user.createdBy !== "user" ||
    user.senderThreadId ||
    user.scheduledTaskId ||
    !reply.runId
  )
    return null;
  const turn = runs.find((run) => run.id === reply.runId);
  if (
    !turn ||
    turn.status !== "completed" ||
    turn.userMessageId !== user.id ||
    (user.runId && user.runId !== reply.runId) ||
    runs.some((r) => r.ordinal > turn.ordinal)
  )
    return null;
  return user.text;
}

export function nextExperimentOptions(
  state: ResearchStudyState,
  thread: ScopedThreadRef,
  projectId: ProjectId,
  request: string,
  reply: string,
  selection: { id: string; run?: string } | null = null,
) {
  const study = state.study;
  const run = state.runs[0];
  if (
    !study ||
    study.projectId !== projectId ||
    // A locally configured study can have no thread. In that case a project
    // default is never enough: the current thread must have selected the study.
    (study.threadId === null
      ? selection?.id !== study.studyId
      : study.threadId !== thread.threadId) ||
    (selection && selection.id !== study.studyId) ||
    !run ||
    (selection?.run && selection.run !== run.runId) ||
    run.studyId !== study.studyId ||
    run.status !== "completed" ||
    run.execution !== "completed" ||
    (study.reportId && state.latestReportId && study.reportId !== state.latestReportId)
  )
    return null;
  // Keep the body editable, including a user's own text prepended in the composer.
  const marker = request
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .findLast((line) => /^(?:연구 기록|Study record) · /u.test(line));
  if (!marker || (marker !== record(state, true) && marker !== record(state, false))) return null;
  const options = parseInterview(reply);
  if (
    !options ||
    options.answers.length > 3 ||
    ![true, false].some((ko) => options.question === nextExperimentQuestion(ko))
  )
    return null;
  const labels = options.answers.map((value) => value.replace(/^\d+\.\s+/u, "").trim());
  if (new Set(labels).size !== labels.length) return null;
  return options;
}
