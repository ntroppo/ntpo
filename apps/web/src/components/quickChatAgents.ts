import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ProviderDriverKind, ServerProvider } from "@ntpo/contracts";
import { Atom } from "effect/reactivity";

import { deriveProviderInstanceEntries, isProviderInstancePickerReady } from "~/providerInstances";
import { serverEnvironment } from "~/state/server";
import { providerClients } from "./settings/providerDriverMeta";

export interface ConnectedAgent {
  readonly driver: ProviderDriverKind;
  readonly name: string;
}

const NO_SERVER = Atom.make<ReadonlyArray<ServerProvider> | null>(null);

/** The agents a chat can start with on one machine, once each, however many accounts they have. */
export function connectedAgents(
  providers: ReadonlyArray<ServerProvider>,
): ReadonlyArray<ConnectedAgent> {
  const agents = new Map<ProviderDriverKind, ConnectedAgent>();
  for (const entry of deriveProviderInstanceEntries(providers)) {
    const client = providerClients.get(entry.driverKind);
    // A cloud agent works on its vendor's machines, not on this one.
    if (client === undefined || client.executionLocation === "cloud") continue;
    if (!agents.has(entry.driverKind) && isProviderInstancePickerReady(entry))
      agents.set(entry.driverKind, { driver: entry.driverKind, name: client.label });
  }
  return [...agents.values()];
}

/** Null until the machine has said which agents it has. */
export function useConnectedAgents(
  environmentId: EnvironmentId | null,
): ReadonlyArray<ConnectedAgent> | null {
  const providers = useAtomValue(
    environmentId === null ? NO_SERVER : serverEnvironment.providersValueAtom(environmentId),
  );
  return providers === null ? null : connectedAgents(providers);
}

const KEYWORDS: Readonly<Record<string, string>> = {
  antigravity: "agy gemini google",
  claudeAgent: "anthropic",
  codex: "openai chatgpt",
  grok: "xai",
};

export const agentKeywords = ({ driver, name }: ConnectedAgent) =>
  `${name} ${KEYWORDS[driver] ?? ""} chat agent 대화`;

export function serverChatLabel(server: string, agent: string, ko: boolean) {
  return ko ? `${server} ${agent} 대화 시작` : `Start ${agent} chat on ${server}`;
}
