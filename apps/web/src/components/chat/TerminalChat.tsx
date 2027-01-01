import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import type { EnvironmentProject, EnvironmentThreadShell } from "@ntpo/client-runtime/state/shell";
import { squashAtomCommandFailure } from "@ntpo/client-runtime/state/runtime";
import {
  AuthTerminalOperateScope,
  AuthTerminalReadScope,
  TERMINAL_CHAT_TERMINAL_ID,
  type ResolvedKeybindingsConfig,
} from "@ntpo/contracts";
import { useGT } from "gt-react";
import * as Schema from "effect/Schema";
import { useState } from "react";

import { TYPOGRAPHY_ADVANCED_STORAGE_KEY } from "~/appearanceFonts";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useEnvironmentQuery } from "../../state/query";
import { useEnvironmentScope } from "../../state/session";
import { terminalEnvironment } from "../../state/terminal";
import { useKnownTerminalSessions } from "../../state/terminalSessions";
import { useAtomCommand } from "../../state/use-atom-command";
import { vcsEnvironment } from "../../state/vcs";
import { TerminalViewport } from "../ThreadTerminalDrawer";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";

/** A chat whose whole screen is the agent's own terminal app. */
export function TerminalChat({
  thread,
  project,
  keybindings,
}: {
  thread: EnvironmentThreadShell;
  project: EnvironmentProject;
  keybindings: ResolvedKeybindingsConfig;
}) {
  const gt = useGT();
  const { environmentId, worktreePath } = thread;
  const canRead = useEnvironmentScope(environmentId, AuthTerminalReadScope);
  const canOperate = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const open = useAtomCommand(terminalEnvironment.open, { reportFailure: false });
  const [advancedTypography] = useLocalStorage(
    TYPOGRAPHY_ADVANCED_STORAGE_KEY,
    false,
    Schema.Boolean,
  );
  const [openInProject, setOpenInProject] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const session = useKnownTerminalSessions({ environmentId, threadId: thread.id })?.find(
    (candidate) => candidate.target.terminalId === TERMINAL_CHAT_TERMINAL_ID,
  );
  const waiting =
    thread.terminalScreen?.needsWorktree === true &&
    worktreePath === null &&
    session === undefined &&
    !openInProject;
  const setup = useEnvironmentQuery(
    waiting
      ? vcsEnvironment.worktreeSetup({ environmentId, input: { threadId: thread.id } })
      : null,
  );
  const cwd = worktreePath ?? project.workspaceRoot;

  if (!canRead) return <Notice text={gt("This connection cannot open terminals.")} />;
  if (waiting) {
    const failed =
      setup.data?.phase === "failed" ||
      setup.data?.phase === "cancelled" ||
      (setup.data === null && setup.dataUpdatedAt > 0);
    return failed ? (
      <Notice
        text={gt("The worktree for this chat could not be created.")}
        detail={setup.data?.error ?? null}
      >
        <Button size="sm" variant="outline" onClick={() => setOpenInProject(true)}>
          {gt("Open in the project folder")}
        </Button>
      </Notice>
    ) : (
      <Notice text={gt("Preparing the worktree…")}>
        <Spinner className="size-4" />
      </Notice>
    );
  }

  const ended = session?.state.status === "exited" || session?.state.status === "error";
  const reopen = async () => {
    setReopening(true);
    const result = await open({
      environmentId,
      input: {
        threadId: thread.id,
        terminalId: TERMINAL_CHAT_TERMINAL_ID,
        cwd,
        worktreePath,
        providerInstanceId: thread.providerInstanceId,
      },
    });
    setReopening(false);
    if (result._tag === "Success") setOpenError(null);
    else {
      const error = squashAtomCommandFailure(result);
      setOpenError(error instanceof Error ? error.message : String(error));
    }
  };
  return (
    <div data-terminal-chat className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 px-2 pt-2">
        <TerminalViewport
          threadRef={scopeThreadRef(environmentId, thread.id)}
          threadId={thread.id}
          terminalId={TERMINAL_CHAT_TERMINAL_ID}
          terminalLabel={thread.title}
          cwd={cwd}
          worktreePath={worktreePath}
          providerInstanceId={thread.providerInstanceId}
          advancedTypography={advancedTypography}
          onSessionExited={() => {}}
          autoFocus
          visible
          keybindings={keybindings}
        />
      </div>
      {ended ? (
        <div className="flex items-center gap-3 border-t border-border px-4 py-2 text-sm">
          <span className="min-w-0 flex-1 text-muted-foreground">
            {openError ?? gt("The terminal has closed. Reopen it to continue this chat.")}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={!canOperate || reopening}
            onClick={() => void reopen()}
          >
            {gt("Reopen")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function Notice({
  text,
  detail = null,
  children,
}: {
  text: string;
  detail?: string | null;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm">
      <p>{text}</p>
      {detail ? <p className="max-w-prose break-words text-muted-foreground">{detail}</p> : null}
      {children}
    </div>
  );
}
