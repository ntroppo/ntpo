import { createMemoryHistory } from "@tanstack/react-router";
import { scopeProjectRef } from "@ntpo/client-runtime/environment";
import { ORCHESTRATION_V2_WS_METHODS, TERMINAL_CHAT_DRIVERS, WS_METHODS } from "@ntpo/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@ntpo/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The draft route loads ChatView lazily; importing it here keeps its first transform out of the test's timeout.
import "~/components/ChatView";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { sendWhenOpened } from "~/research/home/autoSend";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  PROJECT_ID,
  installFakeEnvironment,
  rpcRequests,
  type FakeDriver,
} from "../../../test/fakeEnvironment";
import { render } from "../../../test/render";

vi.mock(
  "../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

async function open(path: string) {
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  // AppRoot brings its own router.
  return render(<AppRoot router={router} />, { router: false });
}

const capabilities = { terminalChats: TERMINAL_CHAT_DRIVERS };

it("starts a chat picked as Terminal with the message, and only that chat", async () => {
  using _environment = installFakeEnvironment([], { capabilities });
  for (const [id, pick] of [
    ["draft-terminal", true],
    ["draft-chat", false],
  ] as const) {
    const draftId = DraftId.make(id);
    useComposerDraftStore
      .getState()
      .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), draftId);
    await using _app = await open(`/draft/${draftId}`);
    const terminal = page.getByRole("button", { name: "Terminal", exact: true });
    await expect.element(terminal).toBeInTheDocument();
    if (pick) await userEvent.click(terminal);
    await userEvent.click(page.getByRole("textbox").first());
    await userEvent.keyboard("Compare the results{Enter}");
    await vi.waitFor(() =>
      expect(rpcRequests(ORCHESTRATION_V2_WS_METHODS.launchThread)).toHaveLength(pick ? 1 : 2),
    );
  }
  const [terminal, chat] = rpcRequests(ORCHESTRATION_V2_WS_METHODS.launchThread);
  expect(terminal).toMatchObject({ terminalPrompt: "Compare the results" });
  expect(terminal).not.toHaveProperty("initialMessage");
  expect(chat).toMatchObject({ initialMessage: { text: "Compare the results" } });
  expect(chat).not.toHaveProperty("terminalPrompt");
});

it("holds a prompt started from Home until the new worktree's base branch is known", async () => {
  using _environment = installFakeEnvironment([], {
    rpc: {
      [WS_METHODS.vcsListRefs]: () =>
        Effect.succeed({
          refs: [{ name: "main", current: true, isDefault: true, worktreePath: null }],
          isRepo: true,
          hasPrimaryRemote: false,
          nextCursor: null,
          totalCount: 1,
        }),
    },
  });
  const draftId = DraftId.make("draft-worktree");
  const drafts = useComposerDraftStore.getState();
  const projectRef = scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID);
  drafts.setProjectDraftThreadId(projectRef, draftId, { envMode: "worktree", branch: null });
  drafts.setPrompt(draftId, "Compare the results");
  sendWhenOpened(draftId, "Compare the results");
  await using _app = await open(`/draft/${draftId}`);
  await expect.element(page.getByRole("textbox").first()).toHaveTextContent("Compare the results");
  drafts.setDraftThreadContext(draftId, { branch: "main" });
  await vi.waitFor(() =>
    expect(rpcRequests(ORCHESTRATION_V2_WS_METHODS.launchThread)).toMatchObject([
      { initialMessage: { text: "Compare the results" }, workspaceStrategy: { type: "worktree" } },
    ]),
  );
});
