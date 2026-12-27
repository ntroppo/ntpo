import { captureBoard } from "../shell/researchBoard.testkit";
import { RouterProvider } from "@tanstack/react-router";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { onOpenCommandPalette } from "~/commandPaletteBus";
import { render, stubGlobal } from "../../../test/render";
import { reviewOrbit } from "../../../../../packages/research-workbench-core/src/loop";
import type { Response } from "../../../../../packages/research-workbench-core/src/model";
import { researchLocaleScope } from "../harness.testkit";
import { publishReviews } from "../workbench/directory";
import type { Picked } from "../workbench/openReport";
import { launch } from "./homeRouter.testkit";

const feed = vi.hoisted(() => ({ active: false }));
vi.mock("../environmentClient", async (original) => ({
  ...(await original<typeof import("../environmentClient")>()),
  environmentResearchClient: () => ({
    studyStateGet: async () => ({ ok: true, value: { study: null } }),
  }),
}));
vi.mock("~/state/entities", async (original) => {
  const projects = Object.freeze([]);
  const sample = { id: "p0", environmentId: "local", title: "Sample project" };
  const chatProjects = [sample];
  const chats = ["Organizing notes", "Waiting for feedback"].map((title, index) => ({
    id: "chat-" + index,
    title,
    projectId: sample.id,
    environmentId: sample.environmentId,
    runtime: { status: "running" },
    hasPendingApprovals: false,
    hasPendingUserInput: index === 1,
    pendingSubagentRequest: null,
    pendingBackgroundTasks: [],
    archivedAt: null,
    deletedAt: null,
    sideChatOf: null,
    lineage: { relationshipToParent: null },
    source: {},
    updatedAt: "2026-12-15T01:20:00Z",
  }));
  return {
    ...(await original<typeof import("~/state/entities")>()),
    useProjects: () => (feed.active ? chatProjects : projects),
    useQuietThreadShells: () => (feed.active ? chats : []),
    useQuietThreadShell: () => null,
    useAllEnvironmentProjectSnapshotsReady: () => true,
    useAllEnvironmentShellsBootstrapped: () => true,
  };
});
vi.mock("~/hooks/useScratchProject", () => ({
  useScratchProject: () => ({ scratchEnvironmentId: () => "local" }),
}));

function reports(saved: boolean | "mixed" = false) {
  const project = {
    id: "sample-1",
    name: "저장된 속도 검토",
    archived: false,
    primary: false,
    sample: true,
    updated: "2026-01-15",
    goal: "",
  };
  const orbit = reviewOrbit(project, {
    versionId: "v1",
    seq: 1,
    checkpointId: "",
    claimCount: 0,
    evidenceCount: 0,
    comparisonCount: 0,
    issues: [],
  });
  const rows = [{ project, orbit }];
  if (saved === "mixed") {
    for (const [id, name, updated] of [
      ["old", "이전 실험", "2025-04-02"],
      ["recent", "MoReD R76 · 속도와 정확도", "2025-05-14"],
    ] as const) {
      const item = { ...project, id, name, updated, sample: false };
      rows.push({
        project: item,
        orbit: reviewOrbit(item, {
          versionId: "v2",
          seq: 2,
          checkpointId: "",
          claimCount: 1,
          evidenceCount: 1,
          comparisonCount: 0,
          issues: [{ kind: "unreviewed_claim", claimId: "c", versionId: "v2" }],
        }),
      });
    }
  }
  const choose = vi.fn<() => Response<Picked>>(() => ({
    ok: true,
    revision: 0,
    data: { handle: "home-files", names: ["study.md"] },
  }));
  const preview = {
    id: "home-preview",
    title: "study",
    files: [{ name: "study.md", kind: "markdown", size: 256 }],
  };
  const bridge = stubGlobal("reviewBridge", {
    onClose: () => () => {},
    call: async ({ method }: { method: string }) => {
      if (method === "imports.choose") return choose();
      if (method === "reports.preview")
        return { ok: true, revision: 1, data: { summary: "", headings: [], files: [] } };
      if (method === "imports.preview") return { ok: true, revision: 0, data: preview };
      return {
        ok: true,
        revision: 1,
        data: saved && method === "projects.home" ? rows : [],
      };
    },
  });
  return {
    choose,
    [Symbol.dispose]() {
      publishReviews([]);
      bridge[Symbol.dispose]();
    },
  };
}

it.each(["ko", "en"] as const)(
  "offers only the two study shortcuts in Research mode on an empty %s home",
  async (locale) => {
    using _locale = researchLocaleScope(locale);
    using bridge = reports();
    using app = launch();
    const ko = locale === "ko";
    const previous = { width: window.innerWidth, height: window.innerHeight };
    try {
      await using screen = await render(<RouterProvider router={app.router} />, { router: false });
      const home = screen.getByRole("region", { name: "Research Loop" });
      const button = (name: string) => home.getByRole("button", { name, exact: true });
      const intake = button(ko ? "기존 연구 이어가기" : "Continue existing research");
      const report = button(ko ? "보고서 열기" : "Open report");
      await button(ko ? "일반 작업" : "General").click();
      expect(report.query()).toBeNull();
      expect(intake.query()).toBeNull();
      expect(home.element().textContent).not.toMatch(/비교 예제|example/iu);
      const general = button(ko ? "일반 작업" : "General");
      const research = button(ko ? "연구 설계" : "Research");
      await expect.element(home.getByRole("textbox")).toHaveFocus();
      (general.element() as HTMLElement).focus();
      await userEvent.keyboard("{ArrowRight}");
      await expect.element(research).toHaveFocus();
      await userEvent.keyboard(" ");
      await expect.element(research).toHaveFocus();
      await expect.element(report).toBeVisible();
      await expect.element(intake).toBeVisible();
      expect(home.element().textContent).not.toMatch(/비교 예제|example/iu);
      await document.fonts.ready;
      for (const width of [320, 360, 1040]) {
        await page.viewport(width, 720);
        for (const action of [intake, report]) {
          expect(action.element().getBoundingClientRect().height).toBe(32);
          expect(getComputedStyle(action.element().querySelector("span")!).fontSize).toBe("14px");
          expect(action.element().scrollWidth).toBe(action.element().clientWidth);
        }
        const first = intake.element().getBoundingClientRect();
        const last = report.element().getBoundingClientRect();
        const modeTop = research.element().getBoundingClientRect().top;
        await general.click();
        expect(research.element().getBoundingClientRect().top).toBe(modeTop);
        await research.click();
        expect(research.element().getBoundingClientRect().top).toBe(modeTop);
        if (ko || width === 1040) expect(first.top).toBe(last.top);
        expect(first.left).toBeGreaterThanOrEqual(0);
        expect(last.right).toBeLessThanOrEqual(width);
      }
      await intake.click();
      await expect.element(page.getByRole("dialog")).toBeVisible();
      await userEvent.keyboard("{Escape}");
      await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
      await report.click();
      await expect.element(page.getByRole("dialog").getByText(/study\.md/u)).toBeVisible();
      expect(app.router.state.location.pathname).toBe("/review");
      expect(app.router.state.location.search).toMatchObject({
        intent: "import",
        target: expect.any(String),
      });
      expect(app.router.state.location.href).not.toMatch(/study\.md|home-files/u);
      expect(bridge.choose).toHaveBeenCalledOnce();
    } finally {
      await page.viewport(previous.width, previous.height);
    }
  },
);

it("keeps saved examples, search, archive navigation and report import in the task list", async () => {
  using _locale = researchLocaleScope("ko");
  using bridge = reports(true);
  using app = launch();
  const search = vi.fn();
  const stop = onOpenCommandPalette(search);
  try {
    await using screen = await render(<RouterProvider router={app.router} />, { router: false });
    const home = screen.getByRole("region", { name: "Research Loop" });
    const button = (name: string) => home.getByRole("button", { name, exact: true });
    await button("작업 목록 1").click();
    await expect.element(home.getByText("저장된 속도 검토")).toBeVisible();
    await button("일반 작업").click();
    expect(button("기존 연구 이어가기").query()).toBeNull();
    expect(button("검색").element().getBoundingClientRect().height).toBe(32);
    expect(button("보고서 열기").element().getBoundingClientRect().height).toBe(32);
    await button("검색").click();
    expect(search).toHaveBeenCalledTimes(1);
    await button("연구 설계").click();
    await expect.element(button("기존 연구 이어가기")).toBeVisible();
    expect(button("보고서 열기").elements()).toHaveLength(1);
    const menu = screen.getByRole("button", { name: "홈 메뉴" });
    await menu.click();
    await page.getByRole("menuitem", { name: "보관함 열기" }).click();
    expect(button("기존 연구 이어가기").query()).toBeNull();
    expect(button("보고서 열기").query()).toBeNull();
    await expect.element(button("검색")).toBeVisible();
    await menu.click();
    await page.getByRole("menuitem", { name: "홈으로 돌아가기" }).click();
    bridge.choose.mockReturnValueOnce({
      ok: false,
      code: "CANCELLED",
      message: "취소",
      retryable: false,
    });
    await button("보고서 열기").click();
    expect(bridge.choose).toHaveBeenCalledOnce();
    expect(app.router.state.location.pathname).toBe("/");
    expect(page.getByRole("alert").query()).toBeNull();
    await expect.element(home.getByText("저장된 속도 검토")).toBeVisible();
    await button("보고서 열기").click();
    await expect.element(page.getByRole("dialog").getByText(/study\.md/u)).toBeVisible();
    expect(bridge.choose).toHaveBeenCalledTimes(2);
  } finally {
    stop();
  }
});

it.each(["ko", "en"] as const)(
  "saves chat visibility from the %s Home menu and recovers from a failed write",
  async (locale) => {
    using _locale = researchLocaleScope(locale);
    using _bridge = reports();
    using app = launch();
    const ko = locale === "ko";
    const key = "ntpo:study-layout:v1";
    const previous = localStorage.getItem(key);
    const layout = {
      order: ["live", "new", "other", "past", "action"],
      compact: true,
      hidePast: true,
      showChats: true,
    };
    try {
      localStorage.setItem(key, JSON.stringify(layout));
      feed.active = true;
      await using screen = await render(<RouterProvider router={app.router} />, { router: false });
      const home = screen.getByRole("region", { name: "Research Loop" });
      const launcher = screen.getByRole("button", { name: ko ? "홈 메뉴" : "Home menu" });
      const toggle = page.getByRole("menuitemcheckbox", {
        name: ko ? "진행·응답 대기 대화 표시" : "Show active chats and chats awaiting a reply",
      });
      const running = home.getByText(/Organizing notes/);
      const waiting = home.getByText(/Waiting for feedback/);
      await home.getByRole("button", { name: ko ? "작업 목록 2" : "Task list 2" }).click();
      await expect.element(running).toBeVisible();
      await expect.element(waiting).toBeVisible();
      (launcher.element() as HTMLButtonElement).focus();
      await userEvent.keyboard("{Enter}");
      expect(page.getByRole("menuitem", { name: ko ? "홈 편집" : "Edit home" }).query()).toBeNull();
      await expect.element(toggle).toHaveAttribute("aria-checked", "true");
      await expect
        .element(page.getByRole("menuitem", { name: ko ? "보관함 열기" : "Open archive" }))
        .toHaveFocus();
      await userEvent.keyboard("{ArrowDown}");
      await expect.element(toggle).toHaveFocus();
      {
        const write = Storage.prototype.setItem;
        using _quota = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
          this: Storage,
          name,
          value,
        ) {
          if (name === key) throw new DOMException("Quota", "QuotaExceededError");
          write.call(this, name, value);
        });
        await userEvent.keyboard(" ");
        await expect.element(page.getByRole("menu").getByRole("alert")).toBeVisible();
        await expect.element(toggle).toHaveAttribute("aria-checked", "true");
        expect(JSON.parse(localStorage.getItem(key) ?? "{}")).toEqual(layout);
        expect(home.element().textContent).toContain("Waiting for feedback");
        expect(home.element().textContent).toContain("Organizing notes");
      }
      await userEvent.keyboard("{Enter}");
      await expect.element(toggle).toHaveAttribute("aria-checked", "false");
      expect(page.getByRole("menu").getByRole("alert").query()).toBeNull();
      expect(JSON.parse(localStorage.getItem(key) ?? "{}")).toEqual({
        ...layout,
        showChats: false,
      });
      await userEvent.keyboard("{Escape}");
      await expect.element(launcher).toHaveFocus();
      await expect.element(running).not.toBeInTheDocument();
      await expect.element(waiting).not.toBeInTheDocument();
      await screen.rerender(<RouterProvider key="reopened" router={app.router} />);
      await launcher.click();
      await expect.element(toggle).toHaveAttribute("aria-checked", "false");
      await toggle.click();
      await userEvent.keyboard("{Escape}");
      await home.getByRole("button", { name: ko ? "작업 목록 2" : "Task list 2" }).click();
      await expect.element(running).toBeVisible();
      await expect.element(waiting).toBeVisible();
      expect(JSON.parse(localStorage.getItem(key) ?? "{}")).toEqual(layout);
      expect(page.getByRole("dialog").query()).toBeNull();
    } finally {
      feed.active = false;
      if (previous === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previous);
    }
  },
);
it("resumes only the most recently updated real report in the reading view", async () => {
  using _locale = researchLocaleScope("ko");
  using _bridge = reports("mixed");
  using app = launch();
  const root = document.documentElement.classList;
  const dark = root.contains("dark");
  const previous = { width: window.innerWidth, height: window.innerHeight };
  try {
    await using screen = await render(<RouterProvider router={app.router} />, { router: false });
    const home = screen.getByRole("region", { name: "Research Loop" });
    const latest = home.getByRole("button", { name: /MoReD R76/ });
    await expect.element(latest).toBeVisible();
    expect(home.getByText("저장된 속도 검토").query()).toBeNull();
    expect(home.getByText("이전 실험").query()).toBeNull();
    await home.getByRole("button", { name: "일반 작업", exact: true }).click();
    for (const width of [1200, 360, 320]) {
      await page.viewport(width, width === 1200 ? 760 : 680);
      root.toggle("dark", width !== 320);
      await captureBoard("landing-" + width);
      const field = home.getByRole("textbox");
      await field.fill("응답 시간이 달라진 이유는?");
      await home.getByRole("button", { name: "연구 설계", exact: true }).click();
      await expect.element(field).toHaveValue("응답 시간이 달라진 이유는?");
      await captureBoard("guided-" + width);
      await field.fill("");
      await home.getByRole("button", { name: "일반 작업", exact: true }).click();
    }
    await home.getByRole("button", { name: "작업 목록 3" }).click();
    await expect.element(home.getByText("이전 실험")).toBeVisible();
    await home.getByRole("button", { name: "목록 접기 3" }).click();
    await latest.click();
    await vi.waitFor(() => expect(app.router.state.location.pathname).toBe("/review/recent"));
    expect(app.router.state.location.search).toEqual({});
  } finally {
    root.toggle("dark", dark);
    await page.viewport(previous.width, previous.height);
  }
});

it("keeps the Home composer interactive while study reads are pending and lets users dismiss alerts", async () => {
  using _locale = researchLocaleScope("ko");
  using _bridge = reports(false);
  using app = launch();
  await using screen = await render(<RouterProvider router={app.router} />, { router: false });
  const home = screen.getByRole("region", { name: "Research Loop" });
  expect(home.getByText("연구를 불러오는 중").query()).toBeNull();
  await expect.element(home.getByRole("textbox")).toBeVisible();
  await home.getByRole("button", { name: "연구 설계", exact: true }).click();
  await expect
    .element(home.getByRole("button", { name: "보고서 열기", exact: true }))
    .toBeVisible();
});
