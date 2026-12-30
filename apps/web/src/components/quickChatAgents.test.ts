import { ProviderInstanceId } from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";

import { agentProvider } from "./connectedAgents.testkit";
import { connectedAgents } from "./quickChatAgents";

const names = (...providers: Parameters<typeof connectedAgents>[0]) =>
  connectedAgents(providers).map(({ name }) => name);

describe("connectedAgents", () => {
  it("lists every kind of agent that can start a chat, beyond the best known three", () => {
    expect(names(agentProvider("cursor"), agentProvider("grok"), agentProvider("codex"))).toEqual([
      "Cursor",
      "Grok Build",
      "Codex",
    ]);
  });

  it("leaves out agents that are off, signed out or not installed", () => {
    expect(
      names(
        agentProvider("antigravity", { status: "error", auth: { status: "unauthenticated" } }),
        agentProvider("codex", { enabled: false, status: "disabled" }),
        agentProvider("opencode", { installed: false, status: "warning" }),
        agentProvider("claudeAgent"),
      ),
    ).toEqual(["Claude"]);
  });

  it("shows an agent once when it has several accounts, if any of them works", () => {
    const work = ProviderInstanceId.make("codex-work");
    const home = ProviderInstanceId.make("codex-home");
    expect(
      names(
        agentProvider("codex", { status: "error" }),
        agentProvider("codex", { instanceId: work }),
        agentProvider("codex", { instanceId: home }),
      ),
    ).toEqual(["Codex"]);
  });

  it("leaves out cloud agents, which do not work on the chosen machine", () => {
    expect(names(agentProvider("claudeCloud"), agentProvider("cursorCloud"))).toEqual([]);
  });
});
