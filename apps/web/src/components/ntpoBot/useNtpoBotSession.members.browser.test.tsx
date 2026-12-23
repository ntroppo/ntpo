import {
  BotProfile,
  ChannelBindingId,
  ChannelConversationId,
  ChannelInputId,
  EnvironmentId,
  ProjectId,
  ThreadId,
  type ChannelIngestInput,
  type ChannelIngestResult,
} from "@ntpo/contracts";
import * as Schema from "effect/Schema";
import type { ReactNode } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";

const environmentId = EnvironmentId.make("members-env");
vi.mock("./useNtpoBotHome", () => ({
  useNtpoBotHome: () => undefined,
  useNtpoBotHomeSettings: () => ({ moveTarget: null, busy: false, error: null }),
}));
vi.mock("./NtpoBotModelPicker", () => ({ NtpoBotModelPicker: () => null }));
vi.mock("./ntpoBotHooks", () => ({
  useNtpoBotEnvironments: () => [
    { environmentId: "members-env", connected: true, supportsChannelLedger: true, primary: true },
  ],
  useLegacyGlobalAgentRoute: () => null,
}));
vi.mock("~/state/entities", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/state/entities")>()),
  useThreadShell: () => ({ runtime: { activeRunId: null }, archivedAt: null, deletedAt: null }),
  resolveThreadDetailRef: (ref: unknown) => ref,
  useThreadVisibleTurnItems: () => [],
  useEnvironmentShellsBootstrapped: () => true,
}));
vi.mock("../WorkspacePageHeader", () => ({
  WorkspacePageHeader: ({ children }: { children: ReactNode }) => <header>{children}</header>,
}));

import { NtpoBotChatView } from "./NtpoBotChatView";
import { NtpoBotChannelContext, type NtpoBotChannelPort } from "./ntpoBotChannelPort";
import { NtpoBotMemberContext } from "./ntpoBotMemberContext";
import { syncNtpoBotMemberThreads, useNtpoBotSession } from "./useNtpoBotSession";

const decodeProfile = Schema.decodeSync(BotProfile);
const encodeProfile = Schema.encodeSync(BotProfile);
const member = decodeProfile({
  botId: "research",
  role: "member",
  name: "Research",
  avatar: null,
  purpose: "",
  defaultModelSelection: null,
  defaultProjectId: null,
  environmentId,
  sessionThreadId: "member-thread",
  createdAt: "2026-11-07T00:00:00.000Z",
  updatedAt: "2026-11-07T00:00:00.000Z",
});

const accepted = (inputId: string): ChannelIngestResult => ({
  inputId: ChannelInputId.make(inputId),
  conversationId: ChannelConversationId.make("conversation"),
  bindingId: ChannelBindingId.make("binding"),
  duplicate: false,
  state: "accepted",
  acceptedAt: "2026-11-07T00:00:00.000Z",
  taskIds: [],
});

function Chat({ bot }: { bot: BotProfile | null }) {
  const session = useNtpoBotSession(undefined, null, bot);
  return (
    <NtpoBotMemberContext value={bot}>
      <section aria-label={bot === null ? "Main chat" : "Member chat"}>
        <NtpoBotChatView {...session} legacyAgentRoute={null} />
      </section>
    </NtpoBotMemberContext>
  );
}

it("sends a member's message to its own conversation and keeps its pending row out of the main chat", async () => {
  let release: (result: ChannelIngestResult) => void = () => {};
  const held = new Promise<ChannelIngestResult>((resolve) => {
    release = resolve;
  });
  const ingested: ChannelIngestInput[] = [];
  const port: NtpoBotChannelPort = {
    ensureBot: vi.fn(async () => ({
      environmentId,
      projectId: ProjectId.make("project"),
      threadId: ThreadId.make("main-thread"),
    })),
    ingest: vi.fn(async (_environmentId, input) => {
      ingested.push(input);
      return held;
    }),
    getBotStatus: vi.fn(async () => ({ bot: null, waitingCount: 0 })),
    listTasks: vi.fn(async () => ({ tasks: [] })),
    useCanSend: () => true,
  };
  await using _screen = await render(
    <NtpoBotChannelContext.Provider value={port}>
      <Chat bot={member} />
      <Chat bot={null} />
    </NtpoBotChannelContext.Provider>,
  );
  const memberChat = page.getByRole("region", { name: "Member chat" });
  const box = memberChat.getByPlaceholder("Message Research");
  await expect.element(box).toBeEnabled();
  await userEvent.type(box, "find sources{Enter}");
  await vi.waitFor(() => expect(ingested).toHaveLength(1));
  expect(ingested[0]).toMatchObject({
    conversationKey: "member-thread",
    replyAddress: { kind: "ntpo", environmentId, threadId: "member-thread" },
    text: "find sources",
  });
  await expect.element(memberChat.getByText("find sources")).toBeVisible();
  await expect
    .element(page.getByRole("region", { name: "Main chat" }).getByText("find sources"))
    .not.toBeInTheDocument();
  release({
    inputId: ChannelInputId.make("member-input"),
    conversationId: ChannelConversationId.make("conversation"),
    bindingId: ChannelBindingId.make("binding"),
    duplicate: false,
    state: "accepted",
    acceptedAt: "2026-11-07T00:00:00.000Z",
    taskIds: [],
  });
});

it("does not send a closed member chat's queued message once the roster no longer lists the member", async () => {
  let releaseMain: (result: ChannelIngestResult) => void = () => {};
  const ingested: ChannelIngestInput[] = [];
  const port: NtpoBotChannelPort = {
    ensureBot: vi.fn(async () => ({
      environmentId,
      projectId: ProjectId.make("project"),
      threadId: ThreadId.make("main-thread"),
    })),
    ingest: vi.fn(async (_environmentId, input) => {
      ingested.push(input);
      return new Promise<ChannelIngestResult>((resolve) => {
        releaseMain = resolve;
      });
    }),
    getBotStatus: vi.fn(async () => ({ bot: null, waitingCount: 0 })),
    listTasks: vi.fn(async () => ({ tasks: [] })),
    useCanSend: () => true,
  };
  const screen = await render(
    <NtpoBotChannelContext.Provider value={port}>
      <Chat bot={member} />
      <Chat bot={null} />
    </NtpoBotChannelContext.Provider>,
  );
  await using _screen = screen;
  const main = page.getByRole("region", { name: "Main chat" }).getByPlaceholder("Message ntpo bot");
  const memberBox = page
    .getByRole("region", { name: "Member chat" })
    .getByPlaceholder("Message Research");
  await expect.element(memberBox).toBeEnabled();
  await expect.element(main).toBeEnabled();
  await userEvent.type(main, "first{Enter}");
  await vi.waitFor(() => expect(ingested).toHaveLength(1));
  await userEvent.type(memberBox, "queued for research{Enter}");
  await screen.rerender(
    <NtpoBotChannelContext.Provider value={port}>
      <Chat bot={null} />
    </NtpoBotChannelContext.Provider>,
  );
  syncNtpoBotMemberThreads(environmentId, []);
  releaseMain(accepted("main-input"));
  const deleted = decodeProfile({ ...encodeProfile(member), state: "deleted" });
  await screen.rerender(
    <NtpoBotChannelContext.Provider value={port}>
      <Chat bot={deleted} />
      <Chat bot={null} />
    </NtpoBotChannelContext.Provider>,
  );
  await expect
    .element(
      page
        .getByRole("region", { name: "Member chat" })
        .getByRole("button", { name: "Retry sending" }),
    )
    .toBeVisible();
  expect(ingested.map((input) => input.text)).toEqual(["first"]);
});

it("keeps a member that runs on another computer from sending through this one", async () => {
  const port: NtpoBotChannelPort = {
    ensureBot: vi.fn(async () => ({
      environmentId,
      projectId: ProjectId.make("project"),
      threadId: ThreadId.make("main-thread"),
    })),
    ingest: vi.fn(async () => accepted("unused")),
    getBotStatus: vi.fn(async () => ({ bot: null, waitingCount: 0 })),
    listTasks: vi.fn(async () => ({ tasks: [] })),
    useCanSend: () => true,
  };
  const elsewhere = decodeProfile({
    ...encodeProfile(member),
    environmentId: "other-env",
  });
  await using _screen = await render(
    <NtpoBotChannelContext.Provider value={port}>
      <Chat bot={elsewhere} />
    </NtpoBotChannelContext.Provider>,
  );
  await expect.element(page.getByPlaceholder("Research isn't available")).toBeDisabled();
  await expect.element(page.getByText("Research runs on another computer.")).toBeVisible();
  expect(port.ingest).not.toHaveBeenCalled();
});
