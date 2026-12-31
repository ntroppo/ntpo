import {
  NTPO_MCP_SERVER_SUPPORT,
  NtpoMcpServer,
  McpServerName,
  type NtpoMcpServer as Server,
} from "@ntpo/contracts";
import * as Schema from "effect/Schema";
import { msg } from "gt-react";

const isServerName = Schema.is(McpServerName);
const isServer = Schema.is(NtpoMcpServer);

export type Draft = {
  name: string;
  transport: "stdio" | "http";
  command: string;
  args: string;
  url: string;
  entries: Array<{ id: string; key: string; value: string }>;
  enabled: boolean;
};

export function draftFor(name = "", server?: Server): Draft {
  return {
    name,
    transport: server?.transport ?? "stdio",
    enabled: server?.enabled ?? true,
    command: server?.transport === "stdio" ? server.command : "",
    args: server?.transport === "stdio" ? server.args.join("\n") : "",
    url: server?.transport === "http" ? server.url : "",
    entries: Object.entries(
      server?.transport === "stdio" ? server.env : (server?.headers ?? {}),
    ).map(([key, value]) => ({ id: key, key, value })),
  };
}

export function serverFromDraft(
  draft: Draft,
  existingNames: ReadonlySet<string>,
  originalName?: string,
): { name: string; server: Server } | { error: string } {
  if (!isServerName(draft.name))
    return {
      error: msg("Use only lowercase letters, numbers and hyphens in the name, 40 at most."),
    };
  if (draft.name !== originalName && existingNames.has(draft.name))
    return { error: msg("A tool with this name already exists.") };
  const keys = draft.entries.map(({ key }) => key);
  if (new Set(keys).size !== keys.length)
    return { error: msg("The same name is entered twice below.") };
  const values = Object.fromEntries(draft.entries.map(({ key, value }) => [key, value]));
  const server =
    draft.transport === "stdio"
      ? {
          enabled: draft.enabled,
          transport: "stdio" as const,
          command: draft.command,
          args: draft.args === "" ? [] : draft.args.split("\n"),
          env: values,
        }
      : { enabled: draft.enabled, transport: "http" as const, url: draft.url, headers: values };
  if (!isServer(server))
    return {
      error: msg("Check the command or address. An address must start with https://."),
    };
  return { name: draft.name, server };
}

export function supportedProviders(transport: Server["transport"]): string {
  const names = [
    ["codex", "Codex"],
    ["claudeAgent", "Claude"],
    ["cursor", "Cursor"],
    ["grok", "Grok"],
    ["antigravity", "Antigravity"],
  ] as const;
  return names
    .filter(([driver]) => NTPO_MCP_SERVER_SUPPORT[driver]?.includes(transport))
    .map(([, label]) => label)
    .join(", ");
}
