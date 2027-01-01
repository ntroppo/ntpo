import { EnvironmentId, ThreadId } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

const persisted = vi.hoisted(() => ({ title: "" }));
vi.mock(import("../../state/session"), async (importOriginal) => ({
  ...(await importOriginal()),
  useEnvironmentScope: () => true,
  readEnvironmentScope: () => true,
}));
vi.mock(import("../../state/use-orchestration-command"), async (importOriginal) => ({
  ...(await importOriginal()),
  useOrchestrationCommand: (() =>
    async ({ input }: { input: { title: string } }) => {
      persisted.title = input.title;
      return { _tag: "Success" };
    }) as never,
}));
vi.mock(import("~/hooks/useThreadActionMenu"), () => ({
  useThreadActionMenu: () => ({ openMenu: () => {}, closeMenu: () => {}, readMenu: () => null }),
}));
vi.mock(import("~/state/fleet"), async (importOriginal) => {
  const { Atom } = await import("effect/reactivity");
  return {
    ...(await importOriginal()),
    fleetPageEnvironmentsAtom: Atom.make([
      { environmentId: "ssh-server", label: "Lab server", sshAliases: ["lab-a"] },
      { environmentId: "this-computer", label: "This computer", sshAliases: [] },
    ]) as never,
  };
});

import { researchLocaleScope } from "~/research/harness.testkit";
import { render } from "../../../test/render";
import { ChatHeader, ChatHeaderTools } from "./ChatHeader";

function header(title: string) {
  return (
    <>
      <ChatHeader
        activeThreadEnvironmentId={EnvironmentId.make("environment")}
        activeThreadId={ThreadId.make("thread")}
        activeThreadTitle={title}
        isServerThread
        activeProject={null}
        parentThreadLink={null}
        onOpenThread={() => {}}
        rightPanelOpen={false}
        onNewThreadInProject={() => {}}
      />
      <div tabIndex={0}>Outside rename</div>
    </>
  );
}

it.each(["blur", "Enter"] as const)(
  "preserves a concurrent title update when an untouched rename ends with %s",
  async (finish) => {
    persisted.title = "New thread";
    await using screen = await render(header(persisted.title));
    await screen.getByRole("button", { name: "Thread actions for New thread" }).dblClick();
    const input = screen.getByRole("textbox", { name: "Thread title" });
    await expect.element(input).toHaveValue("New thread");

    persisted.title = "Fix login redirect";
    await screen.rerender(header(persisted.title));
    if (finish === "Enter") await userEvent.keyboard("{Enter}");
    else await screen.getByText("Outside rename").click();

    await expect.element(input).not.toBeInTheDocument();
    expect(persisted.title).toBe("Fix login redirect");

    await screen.rerender(header(persisted.title));
    await screen.getByRole("button", { name: "Thread actions for Fix login redirect" }).dblClick();
    await screen.getByRole("textbox", { name: "Thread title" }).fill("My edited title");
    persisted.title = "Another concurrent title";
    await screen.rerender(header(persisted.title));
    await userEvent.keyboard("{Enter}");
    await expect
      .element(screen.getByRole("textbox", { name: "Thread title" }))
      .not.toBeInTheDocument();
    expect(persisted.title).toBe("My edited title");
  },
);

it("keeps the Escape that cancels a rename from also reaching window shortcuts", async () => {
  persisted.title = "New thread";
  await using screen = await render(header(persisted.title));
  await screen.getByRole("button", { name: "Thread actions for New thread" }).dblClick();
  const input = screen.getByRole("textbox", { name: "Thread title" });
  await input.fill("Unsaved title");

  // The thread find bar closes from a window keydown listener that skips handled events.
  const windowEscapes: boolean[] = [];
  const recordEscape = (event: KeyboardEvent) => {
    if (event.key === "Escape") windowEscapes.push(event.defaultPrevented);
  };
  window.addEventListener("keydown", recordEscape);
  using _listener = {
    [Symbol.dispose]: () => window.removeEventListener("keydown", recordEscape),
  };
  await userEvent.keyboard("{Escape}");

  await expect.element(input).not.toBeInTheDocument();
  expect(persisted.title).toBe("New thread");
  expect(windowEscapes).toEqual([true]);
});

it("closes the chat tools before it reports a terminal chat's answer", async () => {
  using _locale = researchLocaleScope("ko");
  const onReportAnswer = vi.fn();
  await using screen = await render(
    <ChatHeaderTools
      activeThreadEnvironmentId={EnvironmentId.make("environment")}
      activeThreadId={ThreadId.make("terminal-thread")}
      activeThreadTitle="Benchmark"
      isServerThread={false}
      activeProject={null}
      parentThreadLink={null}
      onOpenThread={() => {}}
      rightPanelOpen={false}
      onNewThreadInProject={() => {}}
      onReportAnswer={onReportAnswer}
    />,
  );
  await screen.getByRole("button", { name: "대화 도구" }).click();
  const menu = page.getByRole("dialog", { name: "대화 도구" });
  await menu.getByRole("button", { name: "Report answer" }).click();
  expect(onReportAnswer).toHaveBeenCalledOnce();
  await expect.element(menu).not.toBeInTheDocument();
});

it("toggles the server terminal from the top bar and leaves it out of the chat tools menu", async () => {
  using _locale = researchLocaleScope("ko");
  const tools = (environment: string) => (
    <ChatHeaderTools
      activeThreadEnvironmentId={EnvironmentId.make(environment)}
      activeThreadId={ThreadId.make("terminal-thread")}
      activeThreadTitle="Benchmark"
      isServerThread={false}
      activeProject={null}
      parentThreadLink={null}
      onOpenThread={() => {}}
      rightPanelOpen={false}
      onNewThreadInProject={() => {}}
    />
  );
  await using screen = await render(tools("ssh-server"));
  const toggle = screen.getByRole("button", { name: "터미널", exact: true });
  await expect.element(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect.element(toggle).toHaveAttribute("aria-pressed", "true");

  await screen.getByRole("button", { name: "대화 도구" }).click();
  const menu = page.getByRole("dialog", { name: "대화 도구" });
  await expect.element(menu).toBeVisible();
  await expect.element(menu.getByRole("button", { name: "터미널" })).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");

  await screen.rerender(tools("this-computer"));
  await expect.element(toggle).not.toBeInTheDocument();
});
