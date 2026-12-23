import type { EnvironmentProject } from "@ntpo/client-runtime/state/models";
import type { ResearchStudyRun, ScopedThreadRef } from "@ntpo/contracts";
import { studyInfo } from "../study/studyNavigation";
import { homeProjectKey } from "./homeProject";
import { confirmedRunning, latestFinished, runMachine } from "./studyActivity";
import { taskMatch } from "./taskSearch";
import { studyStatus, type HomeStudy } from "./useHomeStudies";

export type TaskGroup = "action" | "live" | "other" | "past";
export type TaskFilter = "all" | "action" | "live";

type TaskBase = {
  id: string;
  title: string;
  project: EnvironmentProject;
  host: string;
  group: TaskGroup;
  live: boolean;
  pinned: boolean;
  archived: boolean;
  updatedAt: number;
};

export type StudyTask = TaskBase & {
  kind: "study";
  row: HomeStudy;
  status: ReturnType<typeof studyStatus>;
  active?: ResearchStudyRun | undefined;
  uncertain?: ResearchStudyRun | undefined;
  matched?: ResearchStudyRun | undefined;
};

export type ChatTask = TaskBase & {
  kind: "chat";
  ref: ScopedThreadRef;
  status: "approval" | "reply" | "plan" | "running" | "queued" | "delegated" | "background";
};

export type HomeTask = StudyTask | ChatTask;

export function onHome(task: HomeTask) {
  return !task.archived || task.live || (task.kind === "study" && !!task.uncertain);
}

export function studyTask(row: HomeStudy, host: string): StudyTask {
  const { state, project } = row;
  const info = studyInfo(state);
  const status = studyStatus(state);
  const active =
    state.runs.find(confirmedRunning) ??
    state.runs.find((r) => r.status === "queued" || r.status === "cancel_requested");
  const uncertain = state.runs.find(
    (r) => r.status === "unknown" || (r.status === "running" && !confirmedRunning(r)),
  );
  const live = !!active || status === "running";
  const group = ["review", "plan", "decision", "awaiting_plan", "unknown"].includes(status)
    ? "action"
    : live
      ? "live"
      : status === "completed" || status === "declined"
        ? "past"
        : "other";
  return {
    kind: "study",
    row,
    project,
    host,
    status,
    active,
    uncertain,
    group,
    live,
    id: JSON.stringify(["study", homeProjectKey(project), state.study?.studyId]),
    title: info.title,
    pinned: info.pinned,
    archived: info.archived,
    updatedAt: state.study?.updatedAt ?? 0,
  };
}

export function visibleTasks(
  tasks: HomeTask[],
  archive: boolean,
  scope: string,
  needle: string,
  hidePast: boolean,
) {
  const results: HomeTask[] = [];
  for (const task of tasks) {
    const { project, host } = task;
    if (
      scope &&
      scope !== "host:" + project.environmentId &&
      scope !== "project:" + homeProjectKey(project)
    )
      continue;
    // An archived study can still have work in flight.
    if (archive ? !task.archived : !onHome(task)) continue;
    if (task.kind === "chat") {
      if (
        !needle ||
        [task.title, project.title, host, project.environmentId].some((value) =>
          value.toLowerCase().includes(needle),
        )
      )
        results.push(task);
      continue;
    }
    if (hidePast && task.group === "past" && !archive && !scope && !needle) continue;
    const match = taskMatch(task.row, host, needle);
    if (match) results.push(match.run ? { ...task, matched: match.run } : task);
  }
  return results.sort(
    (a, b) =>
      Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt || a.id.localeCompare(b.id),
  );
}

export function studyDestination(task: StudyTask, section: TaskGroup) {
  if (task.matched) return { run: task.matched };
  if (section === "live") return { run: task.active };
  if (task.status === "review")
    return { run: latestFinished(task.row.state), panel: "evidence" as const };
  if (task.status === "unknown") return { run: task.uncertain };
  if (section === "action") return { panel: "decisions" as const };
  return {};
}

export function studyDetails(task: StudyTask, section: TaskGroup, ko: boolean) {
  const {
    row: { state },
    active,
    title,
    matched,
    host,
  } = task;
  const { run, panel } = studyDestination(task, section);
  const pending = state.questions.find((q) => q.status === "open");
  const prompt = pending?.question?.startsWith(title + ": ")
    ? pending.question.slice(title.length + 2)
    : pending?.question;
  const showRun = section === "live" || !!matched || task.status === "unknown";
  const detail = showRun ? run?.conditionLabel : prompt;
  const machine = run && runMachine(state, run);
  const secondary = !showRun && active ? (runMachine(state, active) ?? host) : null;
  const unit = run?.unit ? " " + run.unit : "";
  const measurement =
    panel === "evidence" && run?.baselineValue != null && run.conditionValue != null
      ? run.baselineValue + unit + " → " + run.conditionValue + unit
      : null;
  const action =
    panel === "decisions"
      ? ko
        ? "요청 보기"
        : "View request"
      : panel === "evidence"
        ? ko
          ? "근거 보기"
          : "View evidence"
        : run
          ? ko
            ? "실행 보기"
            : "View run"
          : ko
            ? "열기"
            : "Open";
  return { detail, machine: machine ?? host, secondary, measurement, action, run, panel };
}
