import type { NtpoMcpServerLaunch } from "@ntpo/contracts";

type Servers = ReadonlyArray<NtpoMcpServerLaunch> | undefined;

export function ntpoSdkServers(servers: Servers) {
  return Object.fromEntries(
    (servers ?? []).map((server) => [
      server.providerName,
      server.transport === "stdio"
        ? {
            type: "stdio" as const,
            command: server.command,
            args: [...server.args],
            env: { ...server.env },
          }
        : { type: "http" as const, url: server.url, headers: { ...server.headers } },
    ]),
  );
}

export function ntpoCodexServers(servers: Servers, configured: object | undefined) {
  if (configured === undefined) return {};
  return Object.fromEntries(
    (servers ?? [])
      .filter((server) => !Object.hasOwn(configured, server.providerName))
      .map((server) => [
        `mcp_servers.${server.providerName}`,
        server.transport === "stdio"
          ? { command: server.command, args: [...server.args], env: { ...server.env } }
          : { url: server.url, http_headers: { ...server.headers } },
      ]),
  );
}

export function ntpoAcpServers(servers: Servers) {
  return (servers ?? []).flatMap((server) =>
    server.transport === "stdio"
      ? [
          {
            name: server.providerName,
            command: server.command,
            args: [...server.args],
            env: Object.entries(server.env).map(([name, value]) => ({ name, value })),
          },
        ]
      : [],
  );
}
