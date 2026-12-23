import { EnvironmentId, ProjectId, ThreadId } from "@ntpo/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import type { NtpoBotChannelPort } from "./ntpoBotChannelPort";
import { useGlobalAgentStore } from "~/globalAgentStore";

import { readNtpoBotWaiting, rememberNtpoBotFromStatus } from "./useNtpoBotWaitingCount";

const environmentId = EnvironmentId.make("env");
const bot = {
  environmentId,
  projectId: ProjectId.make("project"),
  threadId: ThreadId.make("bot"),
};

const task = (taskId: string, kind: "ntpo" | "slack") =>
  ({ taskId, status: "waiting_input", originAddress: { kind } }) as never;

function makePort(overrides: Partial<NtpoBotChannelPort>): NtpoBotChannelPort {
  return {
    ensureBot: vi.fn(),
    getBotStatus: vi.fn(),
    ingest: vi.fn(),
    listTasks: vi.fn(),
    useCanSend: () => true,
    ...overrides,
  };
}

describe("readNtpoBotWaiting", () => {
  it("asks a status-capable server once and learns the bot without paging", async () => {
    const port = makePort({
      getBotStatus: vi.fn(async () => ({ bot, waitingCount: 3 })),
    });
    await expect(
      readNtpoBotWaiting({ port, environmentId, supportsStatus: true, alive: () => true }),
    ).resolves.toEqual({ count: 3, bot });
    expect(port.getBotStatus).toHaveBeenCalledTimes(1);
    expect(port.listTasks).not.toHaveBeenCalled();
  });

  it("pages an older server and counts waiting tasks from every channel once", async () => {
    const listTasks = vi
      .fn<NtpoBotChannelPort["listTasks"]>()
      .mockResolvedValueOnce({ tasks: [task("a", "ntpo"), task("b", "slack")], nextCursor: "1" })
      .mockResolvedValueOnce({ tasks: [task("c", "ntpo"), task("b", "slack")] });
    const port = makePort({ listTasks });
    await expect(
      readNtpoBotWaiting({ port, environmentId, supportsStatus: false, alive: () => true }),
    ).resolves.toEqual({ count: 3, bot: null });
    expect(listTasks).toHaveBeenCalledTimes(2);
    expect(port.getBotStatus).not.toHaveBeenCalled();
  });
});

describe("rememberNtpoBotFromStatus", () => {
  const other = { ...bot, threadId: ThreadId.make("replacement") };
  it("records the bot a status read names", () => {
    useGlobalAgentStore.setState({ botRef: null });
    rememberNtpoBotFromStatus(bot, null);
    expect(useGlobalAgentStore.getState().botRef).toEqual(bot);
  });

  it("ignores a read that an ensure answered over while it was in flight", () => {
    useGlobalAgentStore.setState({ botRef: bot });
    const seenAtRequest = useGlobalAgentStore.getState().botRef;
    useGlobalAgentStore.getState().setBotRef(other);
    rememberNtpoBotFromStatus(bot, seenAtRequest);
    expect(useGlobalAgentStore.getState().botRef).toEqual(other);
  });
});
