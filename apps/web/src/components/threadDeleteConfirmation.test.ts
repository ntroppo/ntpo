import type { EnvironmentThreadShell } from "@ntpo/client-runtime/state/models";
import {
  EnvironmentId,
  type LocalApi,
  ProviderInstanceId,
  RunId,
  type ServerConfig,
} from "@ntpo/contracts";
import type { useGT } from "gt-react";
import { expect, it, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({ configs: new Map<string, unknown>(), ask: vi.fn() }));

vi.mock(import("../state/server"), () => ({ environmentServerConfigsAtom: {} }) as never);
vi.mock(
  import("../rpc/atomRegistry"),
  () => ({ appAtomRegistry: { get: () => state.configs } }) as never,
);
vi.mock(import("../confirmDialog"), () => ({ requestConfirmDialogWithCheckbox: state.ask }));

import { confirmThreadDeletion } from "./threadDeleteConfirmation";

const gt = ((text: string, values?: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => values?.[key] ?? key)) as ReturnType<typeof useGT>;
const environmentId = EnvironmentId.make("env");
const thread = {
  title: "Learning rates",
  environmentId,
  providerInstanceId: ProviderInstanceId.make("work-claude"),
  latestRun: {
    runId: RunId.make("run"),
    status: "completed",
    requestedAt: null,
    startedAt: null,
    completedAt: null,
    assistantMessageId: null,
  },
} satisfies Partial<EnvironmentThreadShell>;
const config = (over: { driver?: string; originals?: string[]; installed?: boolean }) =>
  ({
    environment: {
      capabilities: over.originals ? { originalChatDeletion: over.originals } : {},
    },
    providers: [
      {
        instanceId: "work-claude",
        driver: over.driver ?? "claudeAgent",
        enabled: true,
        installed: over.installed ?? true,
      },
    ],
  }) as unknown as ServerConfig;

function setup(serverConfig: ServerConfig, answer: { confirmed: boolean; checked: boolean }) {
  state.configs = new Map([[environmentId, serverConfig]]);
  state.ask.mockReset().mockResolvedValue(answer);
  const confirm = vi.fn(async () => answer.confirmed);
  return { confirm, api: { dialogs: { confirm } } as unknown as LocalApi };
}

it("offers the original by the agent's name and deletes it only when ticked", async () => {
  const { api } = setup(config({ originals: ["claudeAgent"] }), { confirmed: true, checked: true });
  expect(await confirmThreadDeletion(gt, api, thread)).toEqual({
    deleteOriginalFrom: "claudeAgent",
  });
  expect(state.ask.mock.calls[0]?.[2].label).toBe("Also delete the original saved in Claude Code");
  state.ask.mockResolvedValue({ confirmed: true, checked: false });
  expect(await confirmThreadDeletion(gt, api, thread)).toEqual({});
  state.ask.mockResolvedValue({ confirmed: false, checked: false });
  expect(await confirmThreadDeletion(gt, api, thread)).toBeNull();
});

it.each([
  ["an older server", config({}), thread],
  ["an agent without that ability", config({ driver: "grok", originals: ["codex"] }), thread],
  [
    "an agent that is not installed",
    config({ originals: ["claudeAgent"], installed: false }),
    thread,
  ],
  ["a chat that never ran", config({ originals: ["claudeAgent"] }), { ...thread, latestRun: null }],
])("asks without the checkbox for %s", async (_name, serverConfig, target) => {
  const { api, confirm } = setup(serverConfig, { confirmed: true, checked: false });
  expect(await confirmThreadDeletion(gt, api, target)).toEqual({});
  expect(confirm).toHaveBeenCalledOnce();
  expect(state.ask).not.toHaveBeenCalled();
});
