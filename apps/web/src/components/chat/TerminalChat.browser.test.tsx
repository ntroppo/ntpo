import { createMemoryHistory } from "@tanstack/react-router";
import { TERMINAL_CHAT_DRIVERS, WS_METHODS, type WorktreeSetupSnapshot } from "@ntpo/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@ntpo/contracts/settings";
import type * as Context from "effect/Context";
import * as Stream from "effect/Stream";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The thread route loads ChatView lazily; importing it here keeps its first transform out of the test's timeout.
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  installFakeEnvironment,
  rpcRequests,
  threadWithHistory,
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

it("offers the project folder when a terminal chat's worktree could not be made", async () => {
  const thread = {
    ...threadWithHistory("terminal", 0),
    shell: { terminalScreen: { needsWorktree: true } },
  };
  using _environment = installFakeEnvironment([thread], {
    capabilities,
    rpc: {
      [WS_METHODS.subscribeWorktreeSetup]: () =>
        Stream.make({
          threadId: thread.id,
          phase: "failed",
          error: "main is not a commit",
        } as WorktreeSetupSnapshot),
    },
  });
  await using _app = await open(`/${ENVIRONMENT_ID}/${thread.id}`);
  await expect.element(page.getByText("main is not a commit")).toBeInTheDocument();
  expect(rpcRequests(WS_METHODS.terminalAttach)).toHaveLength(0);
  await userEvent.click(page.getByRole("button", { name: "Open in the project folder" }));
  await vi.waitFor(() =>
    expect(rpcRequests(WS_METHODS.terminalAttach)[0]).toMatchObject({
      terminalId: "agent-chat",
      cwd: "/workspace/render",
    }),
  );
  await expect.element(page.getByRole("textbox", { name: /message/iu })).not.toBeInTheDocument();
});
