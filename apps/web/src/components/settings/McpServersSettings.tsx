import { useGT, useMessages } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import { PlusIcon, TrashIcon } from "~/components/solar";
import type { EnvironmentId, NtpoMcpServer } from "@ntpo/contracts";
import { useState } from "react";
import { randomUUID } from "~/lib/utils";
import { useEnvironmentSettings } from "../../hooks/useSettings";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import {
  draftFor,
  serverFromDraft,
  supportedProviders,
  type Draft,
} from "./McpServersSettings.logic";

export function McpServersSettings() {
  const gt = useGT();
  const { environment, scope } = useSettingsScope();
  const connected =
    environment?.connection.phase === "connected" && environment.serverConfig !== null;
  const projectScoped = scope.kind === "project" || scope.kind === "checkout";
  return (
    <SettingsSection id="mcp-servers" title={gt("External tools")}>
      {connected && environment ? (
        <ServerList
          key={environment.environmentId}
          environmentId={environment.environmentId}
          projectScoped={projectScoped}
        />
      ) : (
        <SettingsRow
          title={gt("Not connected")}
          description={gt("Connect this computer to see its tools.")}
        />
      )}
    </SettingsSection>
  );
}

function ServerList({
  environmentId,
  projectScoped,
}: {
  environmentId: EnvironmentId;
  projectScoped: boolean;
}) {
  const gt = useGT();
  const servers = useEnvironmentSettings(environmentId, (settings) => settings.mcpServers);
  const canWrite =
    useAtomValue(serverEnvironment.updateSettings.permissionAtom(environmentId)) && !projectScoped;
  const update = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  const [editing, setEditing] = useState<{ name?: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (name: string, server: NtpoMcpServer | null) => {
    if (!canWrite || pending) return false;
    setPending(true);
    setError(null);
    const result = await update({
      environmentId,
      input: { patch: { mcpServers: { [name]: server } } },
    });
    setPending(false);
    if (result._tag === "Failure") {
      setError(gt("Setting not saved"));
      return false;
    }
    return true;
  };
  return (
    <>
      {projectScoped ? (
        <p className="px-4 pt-3 text-xs text-muted-foreground">
          {gt("Environment-wide setting. Select an environment to change it.")}
        </p>
      ) : null}
      <SettingsRow
        title={gt("Connect external tools (MCP)")}
        description={gt("For example, connect Notion and agents read your documents themselves.")}
        control={
          <Button
            size="sm"
            variant="outline"
            disabled={!canWrite || pending}
            onClick={() => setEditing({})}
          >
            <PlusIcon aria-hidden />
            {gt("Add tool")}
          </Button>
        }
      />
      {Object.entries(servers ?? {}).map(([name, server]) => (
        <SettingsRow
          key={name}
          title={name}
          description={
            <span>
              {server.transport === "stdio" ? server.command : new URL(server.url).origin}
              <br />
              {gt("Agents that can use it: {agents}", {
                agents: supportedProviders(server.transport),
              })}
            </span>
          }
          control={
            <div className="flex items-center gap-2">
              <Switch
                aria-label={name}
                checked={server.enabled}
                disabled={!canWrite || pending}
                onCheckedChange={(enabled) => void save(name, { ...server, enabled })}
              />
              <Button
                size="xs"
                variant="outline"
                disabled={!canWrite || pending}
                onClick={() => setEditing({ name })}
              >
                {gt("Edit")}
              </Button>
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt("Delete {name}", { name })}
                disabled={!canWrite || pending}
                onClick={() => setRemoving(name)}
              >
                <TrashIcon aria-hidden />
              </Button>
            </div>
          }
        />
      ))}
      {error ? (
        <p role="alert" className="px-4 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {editing !== null ? (
        <ServerDialog
          key={editing.name ?? "new"}
          originalName={editing.name}
          existing={editing.name ? servers?.[editing.name] : undefined}
          names={new Set(Object.keys(servers ?? {}))}
          pending={pending}
          serverError={error}
          save={save}
          onClose={() => setEditing(null)}
        />
      ) : null}
      <AlertDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open && !pending) setRemoving(null);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {gt("Disconnect {name}?", { name: removing ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {gt("The saved keys and tokens for it are deleted too.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" />}>
              {gt("Cancel")}
            </AlertDialogClose>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() => {
                if (removing)
                  void save(removing, null).then((ok) => {
                    if (ok) setRemoving(null);
                  });
              }}
            >
              {gt("Disconnect")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}

function ServerDialog({
  originalName,
  existing,
  names,
  pending,
  serverError,
  save,
  onClose,
}: {
  originalName: string | undefined;
  existing: NtpoMcpServer | undefined;
  names: ReadonlySet<string>;
  pending: boolean;
  serverError: string | null;
  save: (name: string, server: NtpoMcpServer) => Promise<boolean>;
  onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [draft, setDraft] = useState<Draft>(() => draftFor(originalName, existing));
  const [error, setError] = useState<string | null>(null);
  const change = (patch: Partial<Draft>) => setDraft((previous) => ({ ...previous, ...patch }));
  const submit = async () => {
    const result = serverFromDraft(draft, names, originalName);
    if ("error" in result) {
      setError(m(result.error));
      return;
    }
    setError(null);
    if (await save(result.name, result.server)) onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{existing ? gt("Edit tool") : gt("Add tool")}</DialogTitle>
          <DialogDescription>{gt("Applies to threads you start from now on.")}</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <form
            id="mcp-server-form"
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <div className="grid gap-1">
              <Label htmlFor="mcp-name">{gt("Name")}</Label>
              <Input
                id="mcp-name"
                value={draft.name}
                disabled={!!existing}
                onChange={(event) => change({ name: event.target.value })}
              />
            </div>
            <fieldset className="grid gap-1 text-sm">
              <legend>{gt("How to connect")}</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <label>
                  <input
                    type="radio"
                    name="mcp-transport"
                    checked={draft.transport === "stdio"}
                    onChange={() => change({ transport: "stdio", entries: [] })}
                  />{" "}
                  {gt("Run a program")}
                </label>
                <label>
                  <input
                    type="radio"
                    name="mcp-transport"
                    checked={draft.transport === "http"}
                    onChange={() => change({ transport: "http", entries: [] })}
                  />{" "}
                  {gt("Internet address")}
                </label>
              </div>
            </fieldset>
            {draft.transport === "stdio" ? (
              <>
                <div className="grid gap-1">
                  <Label htmlFor="mcp-command">{gt("Command")}</Label>
                  <Input
                    id="mcp-command"
                    value={draft.command}
                    onChange={(event) => change({ command: event.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="mcp-args">{gt("Arguments, one per line")}</Label>
                  <Textarea
                    id="mcp-args"
                    value={draft.args}
                    onChange={(event) => change({ args: event.target.value })}
                  />
                </div>
              </>
            ) : (
              <div className="grid gap-1">
                <Label htmlFor="mcp-url">{gt("Address")}</Label>
                <Input
                  id="mcp-url"
                  value={draft.url}
                  onChange={(event) => change({ url: event.target.value })}
                />
                <p className="text-xs text-muted-foreground">
                  {gt("Don't put keys or tokens in the address. Add them as headers below.")}
                </p>
              </div>
            )}
            <fieldset className="grid gap-2 text-sm">
              <legend>
                {draft.transport === "stdio" ? gt("Environment variables") : gt("Headers")}
              </legend>
              {draft.entries.map((entry, index) => (
                <div key={entry.id} className="flex gap-2">
                  <Input
                    aria-label={gt("Key {number}", { number: index + 1 })}
                    disabled={entry.value === "••••••"}
                    value={entry.key}
                    onChange={(event) =>
                      change({
                        entries: draft.entries.map((row, i) =>
                          i === index ? { ...row, key: event.target.value } : row,
                        ),
                      })
                    }
                  />
                  <Input
                    aria-label={gt("Value {number}", { number: index + 1 })}
                    type="password"
                    value={entry.value}
                    onChange={(event) =>
                      change({
                        entries: draft.entries.map((row, i) =>
                          i === index ? { ...row, value: event.target.value } : row,
                        ),
                      })
                    }
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => change({ entries: draft.entries.filter((_, i) => i !== index) })}
                  >
                    {gt("Remove")}
                  </Button>
                </div>
              ))}
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    change({
                      entries: [...draft.entries, { id: randomUUID(), key: "", value: "" }],
                    })
                  }
                >
                  {gt("Add item")}
                </Button>
              </div>
            </fieldset>
            {error || serverError ? (
              <p role="alert" className="text-sm text-destructive">
                {error || serverError}
              </p>
            ) : null}
          </form>
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            {gt("Cancel")}
          </Button>
          <Button type="submit" form="mcp-server-form" disabled={pending}>
            {gt("Save")}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
