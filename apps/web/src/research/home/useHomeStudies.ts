import { reportKey, reportTitles } from "../shell/reportTabs";
import { studyInfo } from "../study/studyNavigation";
import { confirmedRunning } from "./studyActivity";
import { Atom, type AtomRegistry } from "effect/reactivity";
import { RegistryContext, useAtom } from "@effect/atom-react";
import type { EnvironmentProject } from "@ntpo/client-runtime/state/models";
import type { EnvironmentId, ResearchStudyState } from "@ntpo/contracts";
import { useContext, useEffect, useEffectEvent, useState } from "react";
import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { environmentResearchClient } from "../environmentClient";

export function studyStatus(state: ResearchStudyState) {
  const question = state.questions.find((q) => q.status === "open");
  if (question)
    return question.kind === "next_step"
      ? "review"
      : question.kind === "plan_approval"
        ? "plan"
        : "decision";
  if (
    state.runs.some(
      (run) => run.status === "unknown" || (run.status === "running" && !confirmedRunning(run)),
    )
  )
    return "unknown";
  for (const { status } of state.runs) {
    if (status === "running" || status === "queued" || status === "cancel_requested") return status;
  }
  return state.study?.status ?? "empty";
}

export type HomeStudy = {
  readonly project: EnvironmentProject;
  readonly state: ResearchStudyState;
};

// The sidebar, Home and Fleet can read the same project concurrently. Share only
// unfinished reads within one app session, never a completed result or a failed request.
export const revisionAtom = Atom.make(0).pipe(Atom.withLabel("research:refresh-studies"));
export type StudyLoadFailureKind = "timeout" | "authorization" | "not_found" | "unavailable";
export type StudyLoadFailure = {
  readonly environmentId: EnvironmentId;
  readonly kind: StudyLoadFailureKind;
  readonly detail: string;
};

class StudyReadError extends Error {
  readonly kind: StudyLoadFailureKind;
  readonly detail: string;
  constructor(kind: StudyLoadFailureKind, detail: string) {
    super(detail || kind);
    this.kind = kind;
    this.detail = detail;
  }
}

const READ_TIMEOUT_MS = 5_000;
type Read = Promise<{
  states: ResearchStudyState[];
  partial: boolean;
  failure: Omit<StudyLoadFailure, "environmentId"> | null;
}>;
const pending = new WeakMap<AtomRegistry.AtomRegistry, Map<string, Read>>();

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer = 0;
  return new Promise<T>((resolve, reject) => {
    timer = window.setTimeout(() => reject(new StudyReadError("timeout", "Timed out")), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        window.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function failureOf(
  failure:
    | { readonly kind: "research"; readonly reason: string; readonly message?: string }
    | { readonly kind: "authorization"; readonly message?: string }
    | { readonly kind: "unavailable"; readonly message?: string },
): Omit<StudyLoadFailure, "environmentId"> {
  const detail = typeof failure.message === "string" ? failure.message : "";
  if (failure.kind === "authorization") {
    return { kind: "authorization", detail };
  }
  if (failure.kind === "research") {
    return {
      kind: failure.reason === "not_found" ? "not_found" : "unavailable",
      detail,
    };
  }
  return { kind: "unavailable", detail };
}

function readStudy(registry: AtomRegistry.AtomRegistry, project: EnvironmentProject) {
  let reads = pending.get(registry);
  if (!reads) {
    reads = new Map();
    pending.set(registry, reads);
  }
  const key = `${project.environmentId}:${project.id}`;
  const current = reads.get(key);
  if (current) return current;
  const calls = environmentResearchClient(registry, project.environmentId);
  const list = async () => {
    const result = await calls.studyStateGet({ projectId: project.id });
    if (!result.ok) {
      if (result.failure.kind === "interrupted") {
        return { states: [], partial: false, failure: null };
      }
      const classified = failureOf(result.failure);
      throw new StudyReadError(classified.kind, classified.detail);
    }
    const states = result.value.study ? [result.value] : [];
    const relatedIds = result.value.relatedStudyIds ?? [];
    let partial = false;
    let firstFailure: Omit<StudyLoadFailure, "environmentId"> | null = null;
    if (relatedIds.length > 0) {
      const related = await Promise.all(
        relatedIds.map((studyId) => calls.studyStateGet({ projectId: project.id, studyId })),
      );
      related.forEach((next, idx) => {
        const studyId = relatedIds[idx];
        if (next.ok && next.value.study?.studyId === studyId) {
          states.push(next.value);
          return;
        }
        if (!next.ok && next.failure.kind === "interrupted") return;
        partial = true;
        if (!firstFailure && !next.ok && next.failure.kind !== "interrupted") {
          firstFailure = failureOf(next.failure);
        }
      });
    }
    return { states, partial, failure: firstFailure };
  };
  const read = withTimeout(list(), READ_TIMEOUT_MS).finally(() => reads.delete(key));
  reads.set(key, read);
  return read;
}

export function useHomeStudies(projects: ReadonlyArray<EnvironmentProject>) {
  const registry = useContext(RegistryContext);
  const [revision, setRevision] = useAtom(revisionAtom);
  const activeProjects = projects.filter((p) => p.archivedAt == null);
  const scopeKey = activeProjects
    .map((p) => `${p.environmentId}:${p.id}`)
    .toSorted()
    .join("\0");
  const readActiveProjects = useEffectEvent(() => activeProjects);
  const [snapshot, setSnapshot] = useState<{
    scopeKey: string;
    entries: HomeStudy[];
    failures: number;
    failedEnvironmentIds: EnvironmentId[];
    failedDetails: StudyLoadFailure[];
    revision: number;
    lastComplete: number | null;
  } | null>(null);
  // oxlint-disable-next-line ntpo/react-effect-budget -- Read the visible project list on mount and refresh, discarding replies after leaving the page.
  useEffect(() => {
    let closed = false;
    const list = readActiveProjects();
    const entries: HomeStudy[] = [];
    const failedByEnv = new Map<EnvironmentId, StudyLoadFailure>();
    let failures = 0;
    let next = 0;
    const worker = async () => {
      while (next < list.length) {
        const project = list[next];
        next += 1;
        if (closed || !project) return;
        try {
          const { states, partial, failure } = await readStudy(registry, project);
          if (partial) {
            failures += 1;
            if (!failedByEnv.has(project.environmentId)) {
              failedByEnv.set(project.environmentId, {
                environmentId: project.environmentId,
                kind: failure?.kind ?? "unavailable",
                detail: failure?.detail ?? "",
              });
            }
          }
          for (const state of states) entries.push({ project, state });
        } catch (err) {
          failures += 1;
          if (!failedByEnv.has(project.environmentId)) {
            failedByEnv.set(
              project.environmentId,
              err instanceof StudyReadError
                ? { environmentId: project.environmentId, kind: err.kind, detail: err.detail }
                : {
                    environmentId: project.environmentId,
                    kind: "unavailable",
                    detail: err instanceof Error ? err.message : "",
                  },
            );
          }
        }
      }
    };
    // A project may be on a remote machine. Bound concurrent reads and never tick a study here.
    void Promise.all(Array.from({ length: Math.min(4, list.length) }, worker)).then(() => {
      if (closed) return;
      const checked = Date.now();
      const titles = new Map<string, string>();
      for (const { project, state } of entries) {
        const id = state.study?.studyId;
        if (id)
          titles.set(reportKey(project.environmentId, project.id, id), studyInfo(state).title);
      }
      registry.set(reportTitles, titles);
      const failedDetails = Array.from(failedByEnv.values());
      const failedEnvironmentIds = failedDetails.map((item) => item.environmentId);
      setSnapshot((previous) => ({
        scopeKey,
        entries,
        failures,
        failedEnvironmentIds,
        failedDetails,
        revision,
        lastComplete:
          failures === 0 ? checked : previous?.scopeKey === scopeKey ? previous.lastComplete : null,
      }));
    });
    return () => {
      closed = true;
    };
  }, [scopeKey, registry, revision]);
  const current = snapshot?.scopeKey === scopeKey ? snapshot : null;
  const activeProjectKeys = new Set(activeProjects.map((p) => `${p.environmentId}:${p.id}`));
  const visibleEntries =
    current?.entries ??
    snapshot?.entries.filter((entry) =>
      activeProjectKeys.has(`${entry.project.environmentId}:${entry.project.id}`),
    ) ??
    [];
  const failureCount = current?.failures ?? snapshot?.failures ?? 0;
  const refresh = () => setRevision((n) => n + 1);
  useLiveRefresh(
    () => {
      if (activeProjects.length && current?.revision === revision) refresh();
    },
    { key: "research-projects", intervalMs: failureCount > 0 ? 60_000 : 20_000 },
  );
  return {
    entries: visibleEntries,
    failures: failureCount,
    failedEnvironmentIds: current?.failedEnvironmentIds ?? snapshot?.failedEnvironmentIds ?? [],
    failedDetails: current?.failedDetails ?? snapshot?.failedDetails ?? [],
    lastComplete: current?.lastComplete ?? snapshot?.lastComplete ?? null,
    initialLoading: snapshot === null,
    loading: current?.revision !== revision,
    refresh,
  };
}

const VERSION_MISMATCH_RE = /unknown.*method|method.*not.?found|unsupported|schema/iu;
const DISCONNECTED_RE = /not.?connected|offline|disconnected|closed/iu;

function isSessionOrVersionFailure(item: StudyLoadFailure): boolean {
  return (
    item.kind === "not_found" ||
    item.kind === "authorization" ||
    (item.kind === "unavailable" && VERSION_MISMATCH_RE.test(item.detail))
  );
}

export function formatStudyLoadFailure(
  failedDetails: ReadonlyArray<StudyLoadFailure>,
  hosts: ReadonlyMap<EnvironmentId, string>,
  ko: boolean,
): string | null {
  if (failedDetails.length === 0) return null;
  const parts = failedDetails.map((item) => {
    const label = hosts.get(item.environmentId) ?? item.environmentId;
    const detail = typeof item.detail === "string" ? item.detail.trim() : "";
    let reason: string;
    if (item.kind === "timeout") {
      reason = ko ? "응답 시간 초과" : "timed out";
    } else if (item.kind === "authorization") {
      reason = ko ? "읽기 권한 없음" : "no read access";
    } else if (item.kind === "not_found") {
      reason = ko ? "현재 세션에서 접근 불가" : "unavailable in this session";
    } else if (VERSION_MISMATCH_RE.test(detail)) {
      reason = ko ? "원격 서버 버전 불일치" : "remote server version mismatch";
    } else if (DISCONNECTED_RE.test(detail)) {
      reason = ko ? "원격 ntpo 서버 미연결" : "remote ntpo server disconnected";
    } else if (detail) {
      reason = detail.replace(/\s+/gu, " ").slice(0, 48);
    } else {
      reason = ko ? "원격 ntpo 서버 응답 없음" : "remote ntpo server unavailable";
    }
    return `${label} · ${reason}`;
  });
  if (failedDetails.every(isSessionOrVersionFailure)) {
    return ko
      ? `일부 연구를 불러오지 못했어요 (${parts.join(", ")}).`
      : `Some studies could not be loaded (${parts.join(", ")}).`;
  }
  return ko
    ? `일부 작업을 불러오지 못했어요 (${parts.join(", ")}). 원격 ntpo 서버 상태를 확인해 주세요.`
    : `Some tasks could not be loaded (${parts.join(", ")}). Check the remote ntpo server status.`;
}

export function lastCheckedLabel(time: number | null, ko: boolean) {
  if (!time) return null;
  const checked = new Date(time).toLocaleString(ko ? "ko-KR" : "en-US", {
    dateStyle: "short",
    timeStyle: "short",
  });
  return ko ? "마지막 전체 확인 " + checked : "Last full check " + checked;
}
