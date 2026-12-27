import {
  fleetMachineOwners,
  fleetSshConfigScopes,
  type FleetEnvironment,
  type FleetSnapshot,
  type FleetThread,
} from "@ntpo/client-runtime/state/fleet";
import type { EnvironmentId, ResearchStudyRun } from "@ntpo/contracts";
import { confirmedRunning, latestFinished } from "~/research/home/studyActivity";
import { studyInfo } from "~/research/study/studyNavigation";
import { configHostId } from "./configuredGraph";
import type { HomeStudy } from "~/research/home/useHomeStudies";

export interface FleetExperiment {
  readonly study: HomeStudy;
  readonly run: ResearchStudyRun;
  readonly review: boolean;
  readonly blocked: boolean;
}

export interface ExperimentHost {
  readonly id: string;
  readonly environmentId: EnvironmentId | null;
  readonly label: string;
  readonly aliases: Set<string>;
  readonly localAliases: Set<string>;
  readonly via: string | null;
  readonly experiments: FleetExperiment[];
  readonly threads: FleetThread[];
  readonly local: boolean;
  readonly ssh: boolean;
}

export function isRunning({ run }: FleetExperiment) {
  return run.execution === "running" && confirmedRunning(run);
}

/** The status to show. A run whose machine went silent is not known to be running. */
export function shownRunStatus(exp: FleetExperiment): ResearchStudyRun["status"] {
  return exp.run.status === "running" && !isRunning(exp) ? "unknown" : exp.run.status;
}

export function needsAttention(exp: FleetExperiment) {
  return (
    exp.review ||
    exp.blocked ||
    exp.run.status === "unknown" ||
    (exp.run.status === "running" && !isRunning(exp))
  );
}

// The server supersedes earlier questions when it opens a follow-up. A new
// approval or direction request does not belong to the previous run's device.
export function pendingDecision({ state }: HomeStudy) {
  const question = state.questions.find((q) => q.status === "open" || q.status === "hold");
  if (!question || studyInfo(state).archived || state.study?.status === "declined") return;
  if (question.kind === "next_step" && latestFinished(state)) return;
  return question;
}

export function hasSsh(host: ExperimentHost) {
  return host.ssh || host.aliases.size > 0;
}

export function groupFleetExperiments(
  snapshot: FleetSnapshot,
  environments: readonly FleetEnvironment[],
  primary: EnvironmentId | null,
  studies: readonly HomeStudy[],
  history = false,
  configured: ReadonlySet<string> = new Set(),
) {
  const hosts = new Map<string, ExperimentHost>();
  const byEnvironment = new Map<EnvironmentId, ExperimentHost>();
  const owners = fleetMachineOwners(environments, primary);
  const scopes = fleetSshConfigScopes(environments);
  const scope = (id: EnvironmentId) => scopes.get(id) ?? "environment:" + id;
  const routeKey = (id: EnvironmentId, alias: string) => JSON.stringify([scope(id), alias]);
  const routes = new Map<string, ExperimentHost | null>();
  function bind(id: EnvironmentId, alias: string, host: ExperimentHost) {
    const key = routeKey(id, alias);
    if (routes.has(key) && routes.get(key) !== host) routes.set(key, null);
    else routes.set(key, host);
    host.aliases.add(alias);
    if (primary && scope(id) === scope(primary)) host.localAliases.add(alias);
  }
  for (const m of snapshot.machines) {
    const host: ExperimentHost = {
      id: m.id,
      environmentId: m.environmentId ?? null,
      label: m.label,
      aliases: new Set(),
      localAliases: new Set(),
      via: m.viaLabel ?? null,
      experiments: [],
      threads: [],
      local: primary !== null && m.environmentId === primary,
      ssh: m.kind === "ssh",
    };
    hosts.set(m.id, host);
    if (m.environmentId) byEnvironment.set(m.environmentId, host);
    for (const route of m.reportedAliases) bind(route.via, route.alias, host);
  }
  for (const env of environments) {
    const host = byEnvironment.get(owners.get(env.environmentId) ?? env.environmentId);
    if (!host) continue;
    byEnvironment.set(env.environmentId, host);
    for (const alias of env.sshAliases) {
      if (primary !== null) bind(primary, alias, host);
      else {
        host.aliases.add(alias);
        host.localAliases.add(alias);
      }
    }
  }
  // Include local SSH config even while the desktop environment is loading.
  // Bind before assigning runs so an existing SSH study lands on its device.
  const known = new Set([...hosts.values()].flatMap((host) => [...host.localAliases]));
  for (const alias of configured) {
    if (known.has(alias)) continue;
    const host: ExperimentHost = {
      id: configHostId(alias),
      environmentId: null,
      label: alias,
      aliases: new Set([alias]),
      localAliases: new Set([alias]),
      local: false,
      via: null,
      ssh: true,
      experiments: [],
      threads: [],
    };
    hosts.set(host.id, host);
    if (primary) bind(primary, alias, host);
  }
  for (const thread of snapshot.threads) hosts.get(thread.machineId)?.threads.push(thread);

  for (const study of studies) {
    const { state, project } = study;
    const source = project.environmentId;
    const origin = byEnvironment.get(source);
    // One open result belongs to the latest finished measurement, not every historical run.
    const pending = pendingDecision(study);
    const showResult = !pending && !studyInfo(state).archived && state.study?.status !== "declined";
    const review =
      showResult &&
      state.questions.some(
        (q) => (q.status === "open" || q.status === "hold") && q.kind === "next_step",
      )
        ? latestFinished(state)
        : undefined;
    // Runs are supplied newest first. A retry or a closed study retires an old failure.
    const latest = state.runs[0];
    const blocked =
      (latest?.status === "failed" || latest?.status === "never_started") &&
      showResult &&
      state.study?.status !== "completed"
        ? latest
        : undefined;
    for (const run of state.runs) {
      if (
        !history &&
        run !== review &&
        run !== blocked &&
        !["running", "queued", "unknown", "cancel_requested"].includes(run.status)
      )
        continue;
      let host = origin;
      if (run.targetMode === "ssh") {
        const target = state.targets.find((t) => t.targetId === run.targetId && t.mode === "ssh");
        const alias = target?.sshHost;
        // A port override or a private config can point the same alias at a different server.
        host =
          alias && !target.sshConfigFile && target.sshPort == null
            ? (routes.get(routeKey(source, alias)) ?? undefined)
            : undefined;
        if (!host) {
          const id = JSON.stringify([
            "target",
            scope(source),
            alias ?? [project.id, run.targetId],
            target?.sshPort,
            target?.sshConfigFile,
          ]);
          host = hosts.get(id);
          if (!host) {
            host = {
              id,
              environmentId: null,
              label:
                (alias ?? target?.label ?? run.targetId) +
                (target?.sshPort ? ":" + target.sshPort : ""),
              aliases: new Set(),
              localAliases: new Set(),
              via: origin?.label ?? source,
              local: false,
              ssh: true,
              experiments: [],
              threads: [],
            };
            hosts.set(id, host);
          }
        }
      }
      if (!host) {
        const id = JSON.stringify(["environment", source]);
        host = {
          id,
          environmentId: source,
          label: source,
          aliases: new Set(),
          localAliases: new Set(),
          via: null,
          local: source === primary,
          ssh: false,
          experiments: [],
          threads: [],
        };
        hosts.set(id, host);
        byEnvironment.set(source, host);
      }
      host.experiments.push({ study, run, review: run === review, blocked: run === blocked });
    }
  }
  // Reads finish in arbitrary order. Keep the same runs in place between refreshes.
  for (const host of hosts.values()) {
    host.experiments.sort(
      (a, b) =>
        Number(isRunning(b)) - Number(isRunning(a)) ||
        a.run.startedAt - b.run.startedAt ||
        a.run.runId.localeCompare(b.run.runId),
    );
  }
  function rank(host: ExperimentHost) {
    if (host.experiments.some(isRunning)) return 0;
    if (host.experiments.length) return 1;
    if (host.threads.length) return 2;
    return hasSsh(host) ? 3 : 4;
  }
  return [...hosts.values()].sort(
    (a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label) || a.id.localeCompare(b.id),
  );
}
