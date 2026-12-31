import type { EnvironmentProject } from "@ntpo/client-runtime/state/models";
import type { DeleteProjectInput } from "@ntpo/client-runtime/state/projects";
import { scopeProjectRef } from "@ntpo/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId } from "@ntpo/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { I18nProvider } from "~/i18n/I18nProvider";
import { researchLocaleScope } from "~/research/harness.testkit";
import { ConfirmDialogHost } from "../ConfirmDialogHost";
import { SidebarProvider } from "../ui/sidebar";
import { ToastProvider } from "../ui/toast";
import { SidebarResearchProjects } from "./SidebarResearchProjects";
import "~/index.css";

type DeleteRequest = { environmentId: EnvironmentId; input: DeleteProjectInput };
const state = vi.hoisted(() => ({
  writable: new Set<string>(),
  delete:
    vi.fn<
      (
        request: DeleteRequest,
      ) => Promise<AsyncResult.Success<void> | AsyncResult.Failure<void, Error>>
    >(),
}));

const local = EnvironmentId.make("local");
const gpu = EnvironmentId.make("gpu");
const project = (id: string, title: string, environmentId: EnvironmentId): EnvironmentProject => ({
  id: ProjectId.make(id),
  title,
  environmentId,
  workspaceRoot: `/projects/${id}`,
  repositoryIdentity: null,
  defaultModelSelection: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  scripts: [],
});
const projects = [
  project("p0", "분류 정확도", local),
  project("p1", "응답 시간", gpu),
  { ...project("p2", "Scratch", local), isScratch: true as const },
];
const threads = [
  { id: "t0", environmentId: "local", projectId: "p0", title: "메모 대화", archivedAt: null },
  { id: "t1", environmentId: "local", projectId: "p0", title: "다음 대화", archivedAt: null },
  // The same project id on another machine is a different project.
  { id: "t2", environmentId: "gpu", projectId: "p0", title: "다른 기기 대화", archivedAt: null },
];

vi.mock(import("~/state/entities"), async (original) => ({
  ...(await original()),
  useProjects: () => projects,
  useQuietThreadShells: (() => threads) as never,
  waitForProjectRemoval: async () => true,
}));
vi.mock(import("~/state/environments"), async (original) => ({
  ...(await original()),
  useEnvironmentIdentities: (() => [
    { environmentId: "local", label: "연구실 PC" },
    { environmentId: "gpu", label: "gpu-02" },
  ]) as never,
}));
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentsWithScope: (() => state.writable) as never,
  readEnvironmentScope: (id) => state.writable.has(id),
}));
vi.mock(import("~/state/projects"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    projectEnvironment: { ...actual.projectEnvironment, delete: "delete" as never },
  };
});
vi.mock(import("~/state/use-atom-command"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useAtomCommand: ((command: unknown, options: never) =>
      command === "delete"
        ? state.delete
        : actual.useAtomCommand(command as never, options)) as never,
  };
});
vi.mock("~/research/environmentClient", async () => {
  const { Atom } = await import("effect/reactivity");
  const permissions = Atom.make({});
  return {
    researchPermissionsAtom: () => permissions,
    // The scratch row is listed only while it holds a study.
    environmentResearchClient: () => ({
      studyStateGet: async ({ projectId }: { projectId: string }) => ({
        ok: true,
        value: {
          study:
            projectId === "p2"
              ? {
                  projectId,
                  studyId: "s2",
                  threadId: "ts2",
                  status: "awaiting_plan",
                  hypothesis: "가설",
                }
              : null,
          questions: [],
          runs: [],
        },
      }),
    }),
  };
});

const groups = projects.map((entry) => ({ projectKey: entry.id, memberProjects: [entry] }));

async function mount(scope: readonly string[] = []) {
  state.writable = new Set(["local", "gpu"]);
  state.delete.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  const onScope = vi.fn();
  const screen = await render(
    <I18nProvider>
      <ToastProvider>
        <SidebarProvider>
          <SidebarResearchProjects
            groups={groups}
            scope={scope}
            onScope={onScope}
            onAdd={() => {}}
            conversations={new Map()}
            renderConversations={() => null}
          />
        </SidebarProvider>
        <ConfirmDialogHost />
      </ToastProvider>
    </I18nProvider>,
  );
  return { ...screen, onScope };
}

const row = (name: RegExp) => page.getByRole("button", { name });
const deleteItem = () => page.getByRole("menuitem", { name: "프로젝트 삭제" });
const confirmation = () =>
  page.getByRole("alertdialog", { name: '"분류 정확도" 프로젝트를 삭제할까요?' });

async function askToDelete() {
  await row(/분류 정확도.*연구실 PC/).click({ button: "right" });
  await deleteItem().click();
  await expect.element(confirmation()).toBeVisible();
}

it("offers deletion last and apart from other actions, only for real projects", async () => {
  using _locale = researchLocaleScope("ko");
  await using _screen = await mount();
  await row(/분류 정확도.*연구실 PC/).click({ button: "right" });
  await expect.element(deleteItem()).toBeEnabled();
  const item = deleteItem().element();
  expect(item.previousElementSibling?.getAttribute("role")).toBe("separator");
  expect(item.nextElementSibling).toBeNull();
  expect(item.className).toContain("text-destructive-foreground");
  expect(item.querySelector("svg")).not.toBeNull();

  await userEvent.keyboard("{Escape}");
  await row(/프로젝트 없음.*연구실 PC/).click({ button: "right" });
  await expect.element(page.getByRole("menuitem", { name: "프로젝트 이름 복사" })).toBeVisible();
  await expect.element(page.getByRole("menu").getByText("프로젝트 없음")).toBeVisible();
  await expect.element(deleteItem()).not.toBeInTheDocument();
});

it("disables deletion on a machine this connection cannot change", async () => {
  using _locale = researchLocaleScope("ko");
  await using screen = await mount();
  state.writable = new Set(["local"]);
  await screen.getByRole("button", { name: "작업 새로고침" }).click();
  await row(/응답 시간.*gpu-02/).click({ button: "right" });
  await expect.element(deleteItem()).toBeDisabled();
});

it("states what is lost and deletes nothing when canceled", async () => {
  using _locale = researchLocaleScope("ko");
  await using screen = await mount(["p0"]);
  await askToDelete();
  const dialog = confirmation();
  await expect
    .element(dialog.getByText(/^경로/))
    .toHaveTextContent(
      "경로: /projects/p0 기기: 연구실 PC 이 프로젝트의 대화 2개와 보관된 대화 기록이 함께 지워져요. 실제 폴더와 파일은 삭제되지 않고, ntpo 목록에서만 제거돼요.",
    );
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(state.delete).not.toHaveBeenCalled();
  expect(screen.onScope).not.toHaveBeenCalled();
});

it("deletes the confirmed project with its drafts and drops it from the filter", async () => {
  using _locale = researchLocaleScope("ko");
  const initial = useComposerDraftStore.getState();
  using _store = { [Symbol.dispose]: () => useComposerDraftStore.setState(initial, true) };
  const removed = scopeProjectRef(local, ProjectId.make("p0"));
  const kept = scopeProjectRef(gpu, ProjectId.make("p1"));
  initial.setProjectDraftThreadId(removed, DraftId.make("removed"), {
    threadId: ThreadId.make("draft-0"),
  });
  initial.setProjectDraftThreadId(kept, DraftId.make("kept"), {
    threadId: ThreadId.make("draft-1"),
  });
  await using screen = await mount(["p0", "p1"]);
  await askToDelete();
  await confirmation().getByRole("button", { name: "Confirm" }).click();
  await expect.element(page.getByText('"분류 정확도" 프로젝트를 삭제했어요.')).toBeVisible();
  expect(state.delete.mock.calls).toEqual([
    [{ environmentId: "local", input: { projectId: "p0", force: true } }],
  ]);
  expect(screen.onScope).toHaveBeenCalledExactlyOnceWith(["p1"]);
  const drafts = useComposerDraftStore.getState();
  expect(drafts.getDraftThreadByProjectRef(removed)).toBeNull();
  expect(drafts.getDraftThreadByProjectRef(kept)).not.toBeNull();
});

it("reports a failed deletion, keeps the filter and allows another try", async () => {
  using _locale = researchLocaleScope("ko");
  await using screen = await mount(["p0"]);
  state.delete.mockResolvedValueOnce(AsyncResult.failure(Cause.fail(new Error("서버 연결 끊김"))));
  await askToDelete();
  await confirmation().getByRole("button", { name: "Confirm" }).click();
  await expect.element(page.getByText('"분류 정확도" 프로젝트를 삭제하지 못했어요.')).toBeVisible();
  await expect.element(page.getByText("서버 연결 끊김")).toBeVisible();
  expect(screen.onScope).not.toHaveBeenCalled();
  await askToDelete();
  await confirmation().getByRole("button", { name: "Confirm" }).click();
  await vi.waitFor(() => expect(screen.onScope).toHaveBeenCalledWith([]));
  expect(state.delete).toHaveBeenCalledTimes(2);
});
