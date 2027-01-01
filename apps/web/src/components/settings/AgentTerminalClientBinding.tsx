import { useAtomValue } from "@effect/atom-react";
import { AuthAccessWriteScope, type EnvironmentId, type ThreadId } from "@ntpo/contracts";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import { useGT } from "gt-react";
import { useState } from "react";

import { usePrimaryEnvironmentId } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { environmentShell } from "../../state/shell";
import { useAtomCommand } from "../../state/use-atom-command";
import type { ServerClientSessionRecord } from "../../environments/primary";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";

function bindingErrorMessage(cause: unknown, gt: ReturnType<typeof useGT>): string {
  return cause instanceof Error ? cause.message : gt("Terminal binding could not be saved.");
}

export function AgentTerminalClientBinding({
  clientSession,
}: {
  readonly clientSession: ServerClientSessionRecord;
}) {
  const gt = useGT();
  const environmentId = usePrimaryEnvironmentId();

  // oxlint-disable-next-line ntpo/no-rpc-permission-bypass -- AuthClientSession.client is display metadata, not an RPC client.
  const { client: metadata } = clientSession;
  if (
    environmentId === null ||
    clientSession.subject !== "mcp-client" ||
    metadata.deviceType !== "bot"
  )
    return null;
  return (
    <div className="mt-2">
      <h3 className="text-sm font-medium">{gt("Terminal binding")}</h3>
      <div>
        <BindingControl
          key={`${environmentId}:${clientSession.sessionId}`}
          environmentId={environmentId}
          clientSession={clientSession}
        />
      </div>
    </div>
  );
}

function BindingControl({
  environmentId,
  clientSession,
}: {
  readonly environmentId: EnvironmentId;
  readonly clientSession: ServerClientSessionRecord;
}) {
  // oxlint-disable-next-line ntpo/no-rpc-permission-bypass -- AuthClientSession.client is display metadata, not an RPC client.
  const { client: metadata } = clientSession;
  const gt = useGT();
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const shell = useAtomValue(environmentShell.stateValueAtom(environmentId));
  const binding = config?.settings.agentTerminalClientBindings[clientSession.sessionId];
  const input = {
    patch: {},
    agentTerminalBinding: { sessionId: clientSession.sessionId, threadId: null },
  };
  const allowed = useAtomValue(
    serverEnvironment.updateSettings.permissionAtom(environmentId, input),
  );
  const canManageAccess = useEnvironmentScope(environmentId, AuthAccessWriteScope);
  const persist = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const threads =
    Option.getOrNull(shell.snapshot)?.threads.filter(
      (thread) => thread.archivedAt === null && thread.deletedAt === null,
    ) ?? [];
  const matches = threads.filter((thread) =>
    `${thread.title} ${thread.id}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const pageSize = 20;
  const currentPage = Math.min(page, Math.max(0, Math.ceil(matches.length / pageSize) - 1));
  const disabled = !allowed || !canManageAccess || pending || config === null;
  const save = async (threadId: ThreadId | null) => {
    if (disabled) return;
    setPending(true);
    setError(null);
    try {
      const result = await persist({
        environmentId,
        input: {
          patch: {},
          agentTerminalBinding: { sessionId: clientSession.sessionId, threadId },
        },
      });
      if (result._tag === "Failure") {
        const cause = Cause.squash(result.cause);
        setError(bindingErrorMessage(cause, gt));
      }
    } catch (cause) {
      setError(bindingErrorMessage(cause, gt));
    }
    setPending(false);
  };
  return (
    <div className="mt-3 space-y-2">
      <Input
        aria-label={gt("Search terminal threads")}
        placeholder={gt("Search existing threads")}
        value={query}
        disabled={pending}
        onChange={(event) => {
          setQuery(event.currentTarget.value);
          setPage(0);
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium">{gt("Terminal thread")}</span>
        <Select
          value={binding?.threadId ?? null}
          disabled={disabled || shell.status !== "live"}
          onValueChange={(value) => {
            const thread = threads.find((candidate) => candidate.id === value);
            if (thread) void save(thread.id);
          }}
        >
          <SelectTrigger
            variant="soft"
            aria-label={gt("Terminal thread for {client}", {
              client: metadata.label ?? clientSession.sessionId,
            })}
          >
            <SelectValue>
              {pending
                ? gt("Saving…")
                : binding
                  ? (threads.find((thread) => thread.id === binding.threadId)?.title ??
                    gt("Bound thread unavailable"))
                  : gt("Unbound")}
            </SelectValue>
          </SelectTrigger>
          <SelectPopup align="start" alignItemWithTrigger={false}>
            {matches.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map((thread) => (
              <SelectItem key={thread.id} value={thread.id}>
                {thread.title} · {thread.id}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        {binding ? (
          <Button size="xs" variant="outline" disabled={disabled} onClick={() => void save(null)}>
            {gt("Unbind")}
          </Button>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="xs"
          variant="ghost"
          disabled={currentPage === 0}
          onClick={() => setPage(currentPage - 1)}
        >
          {gt("Previous threads")}
        </Button>
        <span className="text-xs text-muted-foreground">
          {matches.length === 0
            ? gt("No matching threads")
            : gt("Page {page} of {pages}", {
                page: currentPage + 1,
                pages: Math.ceil(matches.length / pageSize),
              })}
        </span>
        <Button
          size="xs"
          variant="ghost"
          disabled={(currentPage + 1) * pageSize >= matches.length}
          onClick={() => setPage(currentPage + 1)}
        >
          {gt("Next threads")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {shell.status !== "live"
          ? `${gt("Connect to load existing threads.")} `
          : threads.length === 0
            ? `${gt("No nonarchived threads are available.")} `
            : ""}
        {gt(
          "Binding applies only to this session in this environment. Unbinding blocks new terminal calls but leaves running terminals for you to close. A new consent session has no binding; revoke the old session explicitly to reduce its access.",
        )}
      </p>
      {!allowed || !canManageAccess ? (
        <p className="text-xs text-muted-foreground">
          {gt("Changing a binding requires settings:write and access:write.")}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
