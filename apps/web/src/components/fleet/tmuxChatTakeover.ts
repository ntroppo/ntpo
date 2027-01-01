import type { EnvironmentProject, EnvironmentThreadShell } from "@ntpo/client-runtime/state/shell";
import type { AgentSessionPane, DesktopTmuxPane, EnvironmentId } from "@ntpo/contracts";
import { normalizeProjectPathForComparison } from "@ntpo/shared/path";

import { logoDriver } from "./FleetTopologyNodes";
import { programOf } from "./fleetTopologyModel";

export type TmuxTakeoverDriver = "claudeAgent" | "codex";

type TakeoverProject = Pick<
  EnvironmentProject,
  "environmentId" | "workspaceRoot" | "archivedAt" | "isScratch"
>;
type TakeoverThread = Pick<
  EnvironmentThreadShell,
  "id" | "providerInstanceId" | "modelSelection" | "archivedAt" | "updatedAt"
>;

/** The chat driver for the agent a pane runs, or null when no chat can continue it. */
export function tmuxAgentDriver(pane: DesktopTmuxPane): TmuxTakeoverDriver | null {
  if (pane.dead || !!pane.jobState) return null;
  const driver = logoDriver(programOf(pane.command).toLowerCase());
  return driver === "claudeAgent" || driver === "codex" ? driver : null;
}

/** Names a pane to the server it runs on. A pane key is `$session|created|tmux pid|%pane`. */
export function tmuxPaneRef(
  pane: DesktopTmuxPane,
  provider: TmuxTakeoverDriver,
): AgentSessionPane | null {
  const match = /^\$\d+\|\d+\|(\d+)\|(%\d{1,12})$/u.exec(pane.key);
  const [, tmuxPid, paneId] = match ?? [];
  return tmuxPid === undefined || paneId === undefined
    ? null
    : { provider, paneId, tmuxPid: Number(tmuxPid) };
}

/** True only when the pane is live, not a background job, and explicitly idle or waiting on input. */
export function canSafelyCloseTmuxPane(pane: DesktopTmuxPane): boolean {
  return (
    !pane.dead &&
    !pane.jobState &&
    (pane.agentState === "waiting_input" || pane.agentState === "idle")
  );
}

/** Where a takeover lands: the pane's own server, or a draft here that reaches it over SSH. */
export type TmuxContinueMode = "server" | "ssh";

export function tmuxContinueLabel(mode: TmuxContinueMode, ko: boolean): string {
  if (mode === "ssh") return ko ? "SSH 요청 작성" : "Draft SSH task";
  return ko ? "채팅으로 이어받기" : "Continue in chat";
}

export function tmuxContinueDescription(
  mode: TmuxContinueMode,
  command: string,
  ko: boolean,
): string {
  if (mode === "ssh") {
    return ko
      ? "이 서버에 SSH로 접속해 tmux 작업을 이어갈 채팅 요청을 작성해요."
      : "Draft a chat request that connects over SSH to continue this tmux session.";
  }
  const program = programOf(command).toLowerCase();
  const target = program || (ko ? "에이전트" : "agent");
  return ko
    ? `이 서버의 tmux ${target} 세션을 ntpo 채팅으로 가져와 이어서 대화해요.`
    : `Import this server's tmux ${target} session into a ntpo chat.`;
}

export function tmuxCwdLabel(cwd: string | undefined, paneName: string): string | null {
  const label = cwd?.replace(/\/+$/u, "").split("/").at(-1) ?? "";
  return label === "" || label.toLowerCase() === paneName.toLowerCase() ? null : label;
}

export function matchProjectForTmuxCwd<T extends TakeoverProject>(
  projects: ReadonlyArray<T>,
  environmentId: EnvironmentId,
  cwd: string,
): T | null {
  const root = normalizeProjectPathForComparison(cwd);
  return (
    projects.find(
      (project) =>
        project.environmentId === environmentId &&
        project.isScratch !== true &&
        project.archivedAt == null &&
        normalizeProjectPathForComparison(project.workspaceRoot) === root,
    ) ?? null
  );
}

function looksLikeDriver(thread: TakeoverThread, driver: TmuxTakeoverDriver): boolean {
  const names = [thread.providerInstanceId, thread.modelSelection?.model ?? ""].map((name) =>
    name.toLowerCase(),
  );
  const marks = driver === "claudeAgent" ? ["claude"] : ["codex", "gpt-"];
  return names.some((name) => marks.some((mark) => name.includes(mark)));
}

/**
 * The imported conversations a pane's agent may be running: those this import added first, then the
 * latest. A pane does not say which one is its own, so more than one is for the person to settle.
 */
export function listResumedThreadCandidates<T extends TakeoverThread>(
  threads: ReadonlyArray<T>,
  {
    driver,
    matchingInstanceIds,
    beforeIds,
  }: {
    readonly driver: TmuxTakeoverDriver;
    readonly matchingInstanceIds: ReadonlySet<string>;
    readonly beforeIds: ReadonlySet<string>;
  },
): ReadonlyArray<T> {
  return threads
    .filter(
      (thread) =>
        thread.archivedAt == null &&
        thread.id.startsWith("import:") &&
        (matchingInstanceIds.size > 0
          ? matchingInstanceIds.has(thread.providerInstanceId)
          : looksLikeDriver(thread, driver)),
    )
    .toSorted(
      (a, b) =>
        Number(beforeIds.has(a.id)) - Number(beforeIds.has(b.id)) ||
        Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
    );
}

/** The first message for an agent on this device that reaches the pane's server over SSH. */
export function buildSshHandoffPrompt({
  alias,
  pane,
  ko,
}: {
  readonly alias: string;
  readonly pane: Pick<DesktopTmuxPane, "name" | "cwd">;
  readonly ko: boolean;
}): string {
  const lines = ko
    ? [
        `SSH 서버 ${alias}에 접속해서 tmux 세션 "${pane.name}"에서 하던 작업을 이어서 해 주세요.`,
        ...(pane.cwd ? [`작업 폴더는 ${pane.cwd} 이에요. 이 폴더에서 진행해 주세요.`] : []),
      ]
    : [
        `Connect to the SSH server ${alias} and continue the work from the tmux session "${pane.name}".`,
        ...(pane.cwd ? [`Work in the folder ${pane.cwd}.`] : []),
      ];
  return lines.join("\n") + "\n";
}
