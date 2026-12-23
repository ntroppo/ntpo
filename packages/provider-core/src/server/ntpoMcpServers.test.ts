import { describe, expect, it } from "vite-plus/test";
import { ntpoAcpServers, ntpoCodexServers, ntpoSdkServers } from "./ntpoMcpServers.ts";

const servers = [
  {
    providerName: "local_ntpo",
    transport: "stdio",
    command: "tool",
    args: ["run"],
    env: { KEY: "value" },
  },
  {
    providerName: "remote_ntpo",
    transport: "http",
    url: "https://example.test/mcp",
    headers: { Authorization: "fixture" },
  },
] as const;

describe("NTPO MCP provider mappings", () => {
  it("maps stdio and HTTP to SDK shapes", () => {
    expect(ntpoSdkServers(servers)).toEqual({
      local_ntpo: { type: "stdio", command: "tool", args: ["run"], env: { KEY: "value" } },
      remote_ntpo: {
        type: "http",
        url: "https://example.test/mcp",
        headers: { Authorization: "fixture" },
      },
    });
  });
  it("maps Codex entries only when the effective config is known and does not conflict", () => {
    expect(ntpoCodexServers(servers, undefined)).toEqual({});
    expect(ntpoCodexServers(servers, { local_ntpo: {} })).toEqual({
      "mcp_servers.remote_ntpo": {
        url: "https://example.test/mcp",
        http_headers: { Authorization: "fixture" },
      },
    });
    expect(ntpoCodexServers(servers, {})).toEqual({
      "mcp_servers.local_ntpo": { command: "tool", args: ["run"], env: { KEY: "value" } },
      "mcp_servers.remote_ntpo": {
        url: "https://example.test/mcp",
        http_headers: { Authorization: "fixture" },
      },
    });
  });
  it("maps only stdio for ACP", () => {
    expect(ntpoAcpServers(servers)).toEqual([
      {
        name: "local_ntpo",
        command: "tool",
        args: ["run"],
        env: [{ name: "KEY", value: "value" }],
      },
    ]);
  });
});
