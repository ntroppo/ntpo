import { useAtomSet } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { Atom } from "effect/reactivity";
import { terminalWorkspaceLocation, type TerminalTarget } from "./deviceTerminalTabs";
import {
  latestForDevice,
  latestForProject,
  useSavedTerminalWorkspaces,
  type WorkspaceProject,
} from "./terminalWorkspacesStore";

export type NewWorkspaceDefaults = {
  readonly project?: WorkspaceProject;
  readonly alias?: string;
};

export type TerminalWorkspaceRequest =
  | { readonly kind: "open"; readonly id: string }
  | { readonly kind: "terminal"; readonly terminal: TerminalTarget }
  | ({ readonly kind: "new" } & NewWorkspaceDefaults);

/**
 * The sidebar sits outside the terminals, which may not be mounted yet, so it leaves its request
 * here. Kept out of the URL, where a link could otherwise start a connection.
 */
export const terminalWorkspaceRequest = Atom.make<TerminalWorkspaceRequest | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("terminal-workspace:request"),
);

/** Terminals run in the desktop app only. */
export const canOpenTerminalWorkspaces = () =>
  typeof window !== "undefined" && !!window.desktopBridge?.openDeviceTerminal;

export function useTerminalWorkspaceLauncher() {
  const { workspaces } = useSavedTerminalWorkspaces();
  const request = useAtomSet(terminalWorkspaceRequest);
  const navigate = useNavigate();
  const ask = (next: TerminalWorkspaceRequest) => {
    request(next);
    void navigate(terminalWorkspaceLocation());
  };
  return {
    openTerminal: (terminal: TerminalTarget) => ask({ kind: "terminal", terminal }),
    openForProject: (project: WorkspaceProject) => {
      const latest = latestForProject(workspaces, project.id);
      ask(latest ? { kind: "open", id: latest.id } : { kind: "new", project });
    },
    openForDevice: (alias: string) => {
      const latest = latestForDevice(workspaces, alias);
      ask(latest ? { kind: "open", id: latest.id } : { kind: "new", alias });
    },
  };
}
