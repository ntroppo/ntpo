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
const RETRY_DELAYS_MS = [2_000, 5_000, 15_000, 30_000];
export const STUDY_RETRY_LIMIT = RETRY_DELAYS_MS.length;

/** Each step re-reads only the projects that failed, in every view at once. */
const retryRoundAtom = Atom.make(0).pipe(
  Atom.keepAlive,
  Atom.withLabel("research:retry-failed-studies"),
);
// The round a project started failing in, so a view opened later continues the same count.
const failingSince = new WeakMap<AtomRegistry.AtomRegistry, Map<string, number>>();

type FailedProject = { readonly key: string; readonly failure: StudyLoadFailure };
const projectKey = (project: EnvironmentProject) => `${project.environmentId}:${project.id}`;

export type StudyRetry = {
  /** The attempt that is running or comes next, from 1. */
  readonly attempt: number;
  /** When the next attempt starts, or null while one is running. */
  readonly at: number | null;
  readonly failures: ReadonlyArray<StudyLoadFailure>;
};

function onePerEnvironment(failed: ReadonlyArray<FailedProject>): StudyLoadFailure[] {
  const first = new Map<EnvironmentId, StudyLoadFailure>();
  for (const { failure } of failed)
    if (!first.has(failure.environmentId)) first.set(failure.environmentId, failure);
  return [...first.values()];
}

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
  const key = projectKey(project);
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
  const [round, setRound] = useAtom(retryRoundAtom);
  const activeProjects = projects.filter((p) => p.archivedAt == null);
  const scopeKey = activeProjects.map(projectKey).toSorted().join("\0");
  const readActiveProjects = useEffectEvent(() => activeProjects);
  const [snapshot, setSnapshot] = useState<{
    scopeKey: string;
    entries: HomeStudy[];
    failed: FailedProject[];
    attempts: number;
    retryAt: number | null;
    revision: number;
    round: number;
    lastComplete: number | null;
  } | null>(null);
  const current = snapshot?.scopeKey === scopeKey ? snapshot : null;
  const readForRetry = useEffectEvent(() => (current?.revision === revision ? current : null));
  // oxlint-disable-next-line ntpo/react-effect-budget -- Read the visible project list on mount, refresh and retry, discarding replies after leaving the page.
  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // With the revision already read, only the retry round moved.
    const previous = readForRetry();
    const retried = previous
      ? new Set(previous.failed.filter(isRetryable).map((item) => item.key))
      : null;
    if (retried?.size === 0) return;
    const active = readActiveProjects();
    const list = retried ? active.filter((p) => retried.has(projectKey(p))) : active;
    const entries = previous?.entries.filter((e) => !retried?.has(projectKey(e.project))) ?? [];
    const failed = previous?.failed.filter((item) => !retried?.has(item.key)) ?? [];
    const since = failingSince.get(registry) ?? new Map<string, number>();
    failingSince.set(registry, since);
    let next = 0;
    const worker = async () => {
      while (next < list.length) {
        const project = list[next];
        next += 1;
        if (closed || !project) return;
        const key = projectKey(project);
        const fail = (kind: StudyLoadFailureKind, detail: string) =>
          failed.push({ key, failure: { environmentId: project.environmentId, kind, detail } });
        try {
          const { states, partial, failure } = await readStudy(registry, project);
          if (partial) fail(failure?.kind ?? "unavailable", failure?.detail ?? "");
          for (const state of states) entries.push({ project, state });
        } catch (err) {
          if (err instanceof StudyReadError) fail(err.kind, err.detail);
          else fail("unavailable", err instanceof Error ? err.message : "");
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
      const failing = new Set(failed.filter(isRetryable).map((item) => item.key));
      for (const project of list) {
        const key = projectKey(project);
        if (!failing.has(key)) since.delete(key);
        else if (!since.has(key)) since.set(key, round);
      }
      const attempts = Math.min(...[...failing].map((key) => round - (since.get(key) ?? round)));
      const delay = RETRY_DELAYS_MS[attempts];
      if (delay !== undefined)
        timer = setTimeout(() => setRound((n) => (n === round ? n + 1 : n)), delay);
      setSnapshot((before) => ({
        scopeKey,
        entries,
        failed,
        attempts,
        retryAt: delay === undefined ? null : checked + delay,
        revision,
        round,
        lastComplete:
          failed.length === 0
            ? checked
            : before?.scopeKey === scopeKey
              ? before.lastComplete
              : null,
      }));
    });
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [scopeKey, registry, revision, round, setRound]);
  const activeProjectKeys = new Set(activeProjects.map(projectKey));
  const visibleEntries =
    current?.entries ??
    snapshot?.entries.filter((entry) => activeProjectKeys.has(projectKey(entry.project))) ??
    [];
  const failed = snapshot?.failed ?? [];
  const retryable = failed.filter(isRetryable);
  const retry: StudyRetry | null =
    snapshot && retryable.length > 0 && snapshot.attempts < STUDY_RETRY_LIMIT
      ? {
          attempt: snapshot.attempts + 1,
          at: current?.revision === revision && current.round === round ? current.retryAt : null,
          failures: onePerEnvironment(retryable),
        }
      : null;
  const refresh = () => setRevision((n) => n + 1);
  useLiveRefresh(
    () => {
      if (activeProjects.length && current?.revision === revision) refresh();
    },
    { key: "research-projects", intervalMs: failed.length > 0 ? 60_000 : 20_000 },
  );
  return {
    entries: visibleEntries,
    failures: failed.length,
    failedEnvironmentIds: onePerEnvironment(failed).map((item) => item.environmentId),
    /** Failures to report now: the ones a retry cannot fix, and the rest once retries ran out. */
    warnings: onePerEnvironment(retry ? failed.filter((item) => !isRetryable(item)) : failed),
    retry,
    retryNow: () => setRound((n) => n + 1),
    lastComplete: snapshot?.lastComplete ?? null,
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

function isRetryable({ failure }: FailedProject): boolean {
  return !isSessionOrVersionFailure(failure);
}

/** "host · reason" for each device that did not answer. */
export function describeStudyFailures(
  failedDetails: ReadonlyArray<StudyLoadFailure>,
  hosts: ReadonlyMap<EnvironmentId, string>,
  ko: boolean,
): string {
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
  return parts.join(", ");
}

export function formatStudyLoadFailure(
  failedDetails: ReadonlyArray<StudyLoadFailure>,
  hosts: ReadonlyMap<EnvironmentId, string>,
  ko: boolean,
): string | null {
  if (failedDetails.length === 0) return null;
  const parts = describeStudyFailures(failedDetails, hosts, ko);
  if (failedDetails.every(isSessionOrVersionFailure)) {
    return ko
      ? `일부 연구를 불러오지 못했어요 (${parts}).`
      : `Some studies could not be loaded (${parts}).`;
  }
  return ko
    ? `일부 작업을 불러오지 못했어요 (${parts}). 1분마다 다시 확인해요.`
    : `Some tasks could not be loaded (${parts}). Checking again every minute.`;
}

export function lastCheckedLabel(time: number | null, ko: boolean) {
  if (!time) return null;
  const checked = new Date(time).toLocaleString(ko ? "ko-KR" : "en-US", {
    dateStyle: "short",
    timeStyle: "short",
  });
  return ko ? "마지막 전체 확인 " + checked : "Last full check " + checked;
}
