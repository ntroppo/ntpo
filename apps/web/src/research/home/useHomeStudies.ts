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
const READ_TIMEOUT_MS = 8_000;
type Read = Promise<{ states: ResearchStudyState[]; partial: boolean }>;
const pending = new WeakMap<AtomRegistry.AtomRegistry, Map<string, Read>>();

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer = 0;
  return new Promise<T>((resolve, reject) => {
    timer = window.setTimeout(() => reject(new Error("Timed out reading studies")), ms);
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
    if (!result.ok) throw new Error("Cannot read studies");
    const states = result.value.study ? [result.value] : [];
    const relatedIds = result.value.relatedStudyIds ?? [];
    let partial = false;
    if (relatedIds.length > 0) {
      const related = await Promise.all(
        relatedIds.map((studyId) => calls.studyStateGet({ projectId: project.id, studyId })),
      );
      related.forEach((next, idx) => {
        const studyId = relatedIds[idx];
        if (next.ok && next.value.study?.studyId === studyId) states.push(next.value);
        else partial = true;
      });
    }
    return { states, partial };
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
    revision: number;
    lastComplete: number | null;
  } | null>(null);
  // oxlint-disable-next-line ntpo/react-effect-budget -- Read the visible project list on mount and refresh, discarding replies after leaving the page.
  useEffect(() => {
    let closed = false;
    const list = readActiveProjects();
    const entries: HomeStudy[] = [];
    const failedEnvs = new Set<EnvironmentId>();
    let failures = 0;
    let next = 0;
    const worker = async () => {
      while (next < list.length) {
        const project = list[next];
        next += 1;
        if (closed || !project) return;
        try {
          const { states, partial } = await readStudy(registry, project);
          if (partial) {
            failures += 1;
            failedEnvs.add(project.environmentId);
          }
          for (const state of states) entries.push({ project, state });
        } catch {
          failures += 1;
          failedEnvs.add(project.environmentId);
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
      const failedEnvironmentIds = Array.from(failedEnvs);
      setSnapshot((previous) => ({
        scopeKey,
        entries,
        failures,
        failedEnvironmentIds,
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
  const refresh = () => setRevision((n) => n + 1);
  useLiveRefresh(
    () => {
      if (activeProjects.length && current?.revision === revision) refresh();
    },
    { key: "research-projects", intervalMs: 20000 },
  );
  return {
    entries: visibleEntries,
    failures: current?.failures ?? snapshot?.failures ?? 0,
    failedEnvironmentIds: current?.failedEnvironmentIds ?? snapshot?.failedEnvironmentIds ?? [],
    lastComplete: current?.lastComplete ?? snapshot?.lastComplete ?? null,
    initialLoading: snapshot === null,
    loading: current?.revision !== revision,
    refresh,
  };
}

export function lastCheckedLabel(time: number | null, ko: boolean) {
  if (!time) return null;
  const checked = new Date(time).toLocaleString(ko ? "ko-KR" : "en-US", {
    dateStyle: "short",
    timeStyle: "short",
  });
  return ko ? "마지막 전체 확인 " + checked : "Last full check " + checked;
}
