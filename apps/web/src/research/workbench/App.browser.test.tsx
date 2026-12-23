import { expect, it, vi } from "vite-plus/test";
import { formatReportDate } from "../ui";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import {
  reviewOrbit,
  type ReviewSummary,
} from "../../../../../packages/research-workbench-core/src/loop";
import type {
  Command,
  Home,
  Project,
  Response,
} from "../../../../../packages/research-workbench-core/src/model";
import { researchLocaleScope } from "../harness.testkit";
import { captureBoard } from "../shell/researchBoard.testkit";
import { ReviewWorkbench } from "./App";
import { publishReviews } from "./directory";
import type { Picked } from "./openReport";

function report(
  name: string,
  data: Partial<ReviewSummary> = {},
  fields: Partial<Project> = {},
): Home {
  const project: Project = {
    id: name,
    name,
    priority: 0,
    phase: "review",
    primary: false,
    sample: false,
    archived: false,
    goal: "",
    due: "",
    revision: 1,
    created: "2026-12-10T07:05:00Z",
    updated: "2026-12-17T08:00:00Z",
    ...fields,
  };
  const orbit = reviewOrbit(project, {
    versionId: "v1",
    seq: 1,
    checkpointId: "",
    claimCount: 0,
    evidenceCount: 0,
    comparisonCount: 0,
    issues: [],
    ...data,
  });
  return { project, orbit, review: orbit.reviewCount, reasons: [], bytes: 0 };
}

const cancelled = { ok: false, code: "CANCELLED", message: "취소", retryable: false } as const;
const picked = (name: string): Response<Picked> => ({
  ok: true,
  revision: 0,
  data: { handle: "pick-" + name, names: [name] },
});

function fixture(
  rows: Home[],
  offline = false,
  dark = false,
  hits: { projectId: string; snippet: string }[] = [],
  lastOpen: string | null = null,
) {
  const root = document.documentElement.classList;
  const previous = root.contains("dark");
  root.toggle("dark", dark);
  const chooseFiles = vi.fn<() => Response<Picked>>(() => cancelled);
  const call = vi.fn(async ({ method, projectId, input }: Command) => {
    if (method === "projects.lastOpen") return { ok: true, revision: 0, data: lastOpen };
    if (method === "imports.choose") return chooseFiles();
    if (method === "imports.preview") {
      const name = String(input.handle).replace(/^pick-/u, "");
      if (name === "empty.md") return { ...cancelled, code: "EMPTY_FILE" };
      return {
        ok: true,
        revision: 0,
        data: {
          id: "preview-" + name,
          title: name.split(".")[0],
          files: [{ name, size: 2048, kind: name.endsWith(".csv") ? "csv" : "markdown" }],
        },
      };
    }
    if (method === "imports.commit") {
      rows.push(report(String(input.name), {}, { id: projectId }));
      return { ok: true, revision: 1, data: "v1" };
    }
    if (method === "projects.resume") {
      const project = rows.find((row) => row.project.id === projectId)?.project;
      if (!project) return cancelled;
      return {
        ok: true,
        revision: project.revision,
        data: { project, versions: [], claims: [], resume: null },
      };
    }
    if (method === "reports.search") return { ok: true, revision: 0, data: hits };
    if (method === "reports.preview")
      return {
        ok: true,
        revision: 0,
        data: {
          ...(projectId === rows[0]?.project.id && rows[1]
            ? { relatedProjects: [rows[1].project.id] }
            : {}),
          ...(projectId === rows[0]?.project.id
            ? {
                figure: {
                  name: "평균 응답 시간",
                  unit: "ms",
                  points: [
                    { label: "Dense", value: 207.950011 },
                    { label: "MoReD", value: 190.21 },
                  ],
                },
              }
            : {}),
          summary: projectId.startsWith("MoReD")
            ? "평균 응답 시간이 207.95 ms에서 190.21 ms로 8.53% 줄었다."
            : projectId === "속도 비교 검토"
              ? "재측정한 R3과 R4의 차이는 1 ms였다."
              : "요약 " + projectId,
          headings: projectId.startsWith("MoReD")
            ? ["공간 질문에서 효과가 컸다", "정확도 비교"]
            : ["측정 방법", "결과"],
          files: ["report.md", "timings.csv"],
        },
      };
    return { ok: true, revision: 0, data: method === "projects.home" ? rows : [] };
  });
  vi.stubGlobal("reviewBridge", { offline, call, onClose: () => () => {} });
  return {
    call,
    chooseFiles,
    requests: (method: string) =>
      call.mock.calls.map(([request]) => request).filter((request) => request.method === method),
    [Symbol.dispose]: () => {
      root.toggle("dark", previous);
      publishReviews([]);
      vi.unstubAllGlobals();
    },
  };
}

it("lists every report by project without review status and searches titles and text", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(960, 560);
  const first = report(
    "MoReD R76 · 속도와 정확도",
    {
      claimCount: 1,
      evidenceCount: 3,
      issues: [{ kind: "unreviewed_claim", claimId: "claim", versionId: "v1" }],
    },
    { updated: "2026-12-17T08:00:00Z" },
  );
  first.files = 3;
  const second = report("속도 비교 검토", {}, { updated: "2026-12-14T08:00:00Z" });
  const archived = report(
    "depth 병합 0.5B 평가",
    { checkpointId: "checkpoint" },
    { archived: true, updated: "2026-11-19T08:00:00Z" },
  );
  using bridge = fixture([first, second, archived], false, true, [
    { projectId: second.project.id, snippet: "재측정 결과" },
  ]);
  const choose = vi.fn();
  await using screen = await render(
    <div className="h-dvh">
      <ReviewWorkbench chooseProject={choose} />
    </div>,
  );
  await expect.element(screen.getByRole("heading", { name: "보고서", exact: true })).toBeVisible();
  const unfiled = screen.getByRole("region", { name: "미분류" });
  await expect.element(unfiled).toBeVisible();

  await expect
    .element(unfiled.getByText(formatReportDate("2026-12-17T08:00:00Z", "ko") + " · 파일 3개"))
    .toBeVisible();
  expect(screen.container.textContent).not.toMatch(/미검토 주장|검토 전|스냅샷 저장됨/u);
  await captureBoard("reports");
  await screen.getByRole("button", { name: /depth 병합/u }).click();
  expect(choose).toHaveBeenCalledWith(archived.project.id, archived.orbit.destination);
  await screen.getByRole("searchbox", { name: "보고서 검색" }).fill("재측정");
  await expect.element(screen.getByText("재측정 결과")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: /속도 비교 검토/u })).toBeVisible();
  expect(screen.getByRole("button", { name: /MoReD R76/u }).all()).toHaveLength(0);
  expect(bridge.requests("reports.search").at(-1)?.input).toEqual({ query: "재측정" });
  await screen.getByRole("searchbox", { name: "보고서 검색" }).fill("MoReD");
  await expect.element(screen.getByRole("button", { name: /MoReD R76/u })).toBeVisible();
  await screen.getByRole("searchbox", { name: "보고서 검색" }).fill("없는 보고서");
  await expect.element(screen.getByText("찾는 보고서가 없어요.")).toBeVisible();
  await screen.getByRole("button", { name: "검토 메뉴" }).click();
  expect(page.getByRole("menuitem", { name: "보관함" }).all()).toHaveLength(0);
});

it("opens cards directly and keeps evidence, files and related reports in details", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(1440, 800);
  const first = report("MoReD R76 · 속도와 정확도", {}, { updated: "2026-12-17T08:00:00Z" });
  const second = report("속도 비교 검토", {}, { updated: "2026-12-14T08:00:00Z" });
  using bridge = fixture([first, second], false, true);
  const choose = vi.fn();
  await using screen = await render(
    <div className="h-dvh">
      <ReviewWorkbench chooseProject={choose} />
    </div>,
  );
  await expect.element(screen.getByText(/평균 응답 시간이 207/u).last()).toBeVisible();
  await expect.element(screen.getByText("8.53% 줄었다", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("207.95", { exact: true })).toBeVisible();
  await captureBoard("reports-wide");
  await page.viewport(390, 780);
  await captureBoard("reports-phone");
  await page.viewport(1440, 800);
  await screen.getByRole("button", { name: "보고서 상세" }).first().click();
  const preview = page.getByRole("article");
  await expect.element(preview.getByText(/평균 응답 시간이 207/u)).toBeVisible();
  await expect
    .element(preview.getByRole("region", { name: "목차" }))
    .toHaveTextContent("목차공간 질문에서 효과가 컸다정확도 비교");
  await expect.element(preview.getByText("report.md · timings.csv")).toBeVisible();
  const related = preview.getByRole("region", { name: "이 결정이 쓰인 다른 연구" });
  await related.getByRole("button").click();
  expect(choose).toHaveBeenCalledWith(second.project.id, second.orbit.destination);
  choose.mockClear();
  await screen.getByRole("button", { name: first.project.name, exact: true }).click();
  expect(choose).toHaveBeenCalledWith(first.project.id, first.orbit.destination);
  expect(bridge.requests("reports.preview")).toHaveLength(2);
});

it("groups by the source project, moves selected reports together and keeps source links", async () => {
  using _locale = researchLocaleScope("ko");
  const key = "ntpo:report-library:v1";
  const old = localStorage.getItem(key);
  localStorage.removeItem(key);
  try {
    await page.viewport(1330, 910);
    const first = report(
      "MoReD R76 · 속도와 정확도",
      {},
      { linkedProjectId: "MoReD", linkedEnvironmentId: "studio" },
    );
    const second = report(
      "속도 비교 검토",
      {},
      { linkedProjectId: "MoReD", linkedEnvironmentId: "studio" },
    );
    const third = report(
      "깊이 비교 결과",
      {},
      { linkedProjectId: "Depth", linkedEnvironmentId: "studio" },
    );
    const fourth = report("평가 검수");
    using bridge = fixture([first, second, third, fourth], false, true);
    const choose = vi.fn();
    await using screen = await render(
      <div className="h-dvh">
        <ReviewWorkbench chooseProject={choose} />
      </div>,
    );
    const group = screen.getByRole("region", { name: "MoReD", exact: true });
    const heading = group.getByRole("button", { name: "MoReD 2" });
    await expect.element(heading).toBeVisible();
    await heading.click();
    expect(group.getByText(first.project.name).all()).toHaveLength(0);
    await heading.click();
    await expect.element(group.getByText(/평균 응답 시간이 207/u)).toBeVisible();
    await captureBoard("reports-projects");
    await screen.getByRole("button", { name: "여러 개 선택" }).click();
    for (const row of [second, fourth])
      await screen.getByRole("button", { name: row.project.name, exact: true }).click();
    expect(choose).not.toHaveBeenCalled();
    screen.container.querySelector("main")?.scrollTo(0, 0);
    await page.viewport(1330, 1320);
    await captureBoard("reports-multiple");
    await screen.getByRole("button", { name: "분류 변경", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Depth", exact: true }).click();
    await page.getByRole("button", { name: "적용", exact: true }).click();
    const depth = screen.getByRole("region", { name: "Depth", exact: true });
    for (const row of [second, fourth])
      await expect
        .element(depth.getByRole("button", { name: row.project.name, exact: true }))
        .toBeVisible();
    expect(bridge.requests("projects.link")).toHaveLength(0);
    expect(second.project.linkedProjectId).toBe("MoReD");
    await screen.getByRole("button", { name: "목록으로 보기" }).click();
    await captureBoard("reports-list");
    await depth.getByRole("button", { name: "즐겨찾기" }).first().click();
    await screen.getByRole("button", { name: "즐겨찾기", exact: true }).first().click();
    await expect.element(depth.getByRole("button", { name: "Depth 1" })).toBeVisible();
    await screen.getByRole("button", { name: "전체", exact: true }).click();
    bridge.chooseFiles.mockReturnValueOnce(picked("latency.csv"));
    await depth.getByRole("button", { name: "Depth · 보고서 추가" }).click();
    await expect.element(page.getByRole("dialog")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    expect(bridge.requests("imports.commit")).toHaveLength(0);
    bridge.chooseFiles.mockReturnValueOnce(picked("retimed.csv"));
    await depth.getByRole("button", { name: "Depth · 보고서 추가" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "가져오기", exact: true }).click();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    expect(bridge.requests("imports.commit")).toHaveLength(1);
    expect(bridge.requests("imports.commit")[0]?.input).not.toHaveProperty("linkedProjectId");
  } finally {
    if (old === null) localStorage.removeItem(key);
    else localStorage.setItem(key, old);
  }
});

it.each(["ko", "en"] as const)("switches same-day reports by keyboard in %s", async (locale) => {
  using _locale = researchLocaleScope(locale);
  const ko = locale === "ko";
  await page.viewport(ko ? 360 : 896, 720);
  const name = ko
    ? "캐시 적용 전후 응답 시간 비교 · 동시 사용자 100명"
    : "Cache latency for 100 concurrent users";
  const rows = [
    report(name, {}, { id: "first" }),
    report(name, {}, { id: "second" }),
    report(name, {}, { id: "older", updated: "2026-12-15T12:00:00Z" }),
    report("Archived only", {}, { archived: true }),
  ];
  using _bridge = fixture(rows);
  const choose = vi.fn();
  await using screen = await render(
    <ReviewWorkbench
      chooseProject={choose}
      entry={{ projectId: "first", intent: undefined, target: undefined }}
    />,
  );
  const picker = screen.getByRole("combobox", { name: ko ? "검토 프로젝트" : "Review project" });
  const menu = page.getByRole("listbox");
  const day = (iso: string) => formatReportDate(iso, locale) ?? "";
  const sameDay = (n: number) =>
    new RegExp(
      `\\(${n}\\).*${day("2026-12-17T08:00:00Z").replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}`,
      "u",
    );
  const current = menu.getByRole("option", { name: sameDay(1) });
  const next = menu.getByRole("option", { name: sameDay(2) });
  const openPicker = async () => {
    await userEvent.keyboard("{Enter}");
    await expect.element(menu).toBeVisible();
    await expect.element(current).toHaveAttribute("aria-selected", "true");
    await expect.element(current).toHaveFocus();
  };
  await expect.element(picker).toBeVisible();
  picker.element().focus();
  await openPicker();
  await expect.element(menu.getByText(day("2026-12-15T12:00:00Z"))).toBeVisible();
  await expect.element(next).toBeVisible();
  expect(menu.element().textContent).toContain("Archived only");
  await userEvent.keyboard("{Escape}");
  await expect.element(menu).not.toBeInTheDocument();
  await expect.element(picker).toHaveFocus();
  expect(choose).not.toHaveBeenCalled();
  await openPicker();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(next).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(choose).toHaveBeenCalledWith("second"));
  expect(choose).toHaveBeenCalledOnce();
  await expect.element(menu).not.toBeInTheDocument();
  await screen.getByRole("button", { name: ko ? "검토 홈" : "Review home" }).click();
  expect(choose).toHaveBeenLastCalledWith("");
});

it("opens the file picker directly and leaves the empty list untouched on cancel", async () => {
  using _locale = researchLocaleScope("en");
  await page.viewport(320, 600);
  using bridge = fixture([]);
  await using screen = await render(
    <div className="h-dvh">
      <ReviewWorkbench />
    </div>,
  );
  await expect.element(screen.getByRole("heading", { name: "Reports" })).toBeVisible();
  await expect.element(screen.getByText("No reports yet.")).toBeVisible();
  expect(screen.container.textContent).not.toMatch(/example|Select a sentence/iu);
  const landing = screen.container.querySelector("[data-review=landing]")!;
  expect(landing.scrollWidth).toBe(landing.clientWidth);
  await captureBoard("empty");
  await screen.getByRole("button", { name: "Add report", exact: true }).click();
  expect(bridge.chooseFiles).toHaveBeenCalledOnce();
  await expect.element(screen.getByText("No reports yet.")).toBeVisible();
  expect(page.getByRole("dialog").query()).toBeNull();
  expect(page.getByRole("alert").query()).toBeNull();
  expect(bridge.requests("imports.preview")).toHaveLength(0);
  expect(bridge.requests("imports.commit")).toHaveLength(0);
});

it("previews each file once and imports only the confirmed replacement", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(360, 700);
  using bridge = fixture([report("기존 연구")]);
  bridge.chooseFiles
    .mockReturnValueOnce(picked("draft.md"))
    .mockReturnValueOnce(cancelled)
    .mockReturnValueOnce(picked("final.md"));
  await using screen = await render(<ReviewWorkbench />);
  await expect.element(screen.getByRole("button", { name: /기존 연구/u })).toBeVisible();
  const open = screen.getByRole("button", { name: "보고서 추가", exact: true });
  open.element().focus();
  await userEvent.keyboard("{Enter}");
  const preview = page.getByRole("dialog");
  const again = preview.getByRole("button", { name: "다시 선택" });
  await expect.element(again).toBeVisible();
  expect(preview.element().textContent?.match(/draft\.md/gu)).toHaveLength(1);
  expect(preview.getByRole("tablist").query()).toBeNull();
  expect(bridge.requests("imports.preview")).toHaveLength(1);
  expect(bridge.requests("imports.commit")).toHaveLength(0);
  await again.click();
  await expect.element(preview.getByText(/draft\.md/u)).toBeVisible();
  expect(preview.getByRole("alert").query()).toBeNull();
  await again.click();
  await expect.element(preview.getByText(/final\.md/u)).toBeVisible();
  expect(preview.element().textContent).not.toContain("draft.md");
  expect(bridge.requests("imports.preview").map((request) => request.input.handle)).toEqual([
    "pick-draft.md",
    "pick-final.md",
  ]);
  expect(bridge.requests("imports.commit")).toHaveLength(0);
  expect(bridge.requests("projects.saveResume")).toHaveLength(0);
  const name = preview.getByRole("textbox", { name: "이름", exact: true });
  await expect.element(name).toHaveValue("final");
  await name.fill("완료 보고서");
  await preview.getByRole("button", { name: "가져오기", exact: true }).click();
  await expect.element(preview).not.toBeInTheDocument();
  expect(bridge.requests("imports.commit")).toMatchObject([
    {
      projectId: bridge.requests("imports.preview")[1]?.projectId,
      input: { handle: "preview-final.md", name: "완료 보고서" },
    },
  ]);
  expect(bridge.requests("projects.saveResume")[0]?.input.file).toBe("final.md");
});

it("reports a picker failure and allows the list shortcut to open a new selection", async () => {
  using _locale = researchLocaleScope("en");
  using bridge = fixture([report("Saved report")]);
  bridge.chooseFiles
    .mockReturnValueOnce({ ...cancelled, code: "INVALID_FILE" })
    .mockReturnValueOnce(picked("values.csv"));
  await using screen = await render(<ReviewWorkbench />);
  const open = screen.getByRole("button", { name: "Add report", exact: true });
  await open.click();
  const alert = page.getByRole("alert");
  await expect.element(alert).toBeVisible();
  expect(alert.element().textContent).toContain("Unsupported file or over 50 MiB.");
  expect(bridge.requests("imports.preview")).toHaveLength(0);
  await userEvent.keyboard("{Control>}o{/Control}");
  const dialog = page.getByRole("dialog");
  await expect.element(dialog.getByText(/values\.csv/u)).toBeVisible();
  await expect.element(dialog.getByRole("button", { name: "Paste text instead" })).toBeVisible();
  expect(bridge.chooseFiles).toHaveBeenCalledTimes(2);
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(bridge.requests("imports.cancel")).toHaveLength(1);
  expect(bridge.requests("imports.commit")).toHaveLength(0);
  await expect.element(screen.getByRole("button", { name: /Saved report/u })).toBeVisible();
});

it("invalidates the old preview if its replacement fails validation", async () => {
  using _locale = researchLocaleScope("en");
  using bridge = fixture([]);
  bridge.chooseFiles
    .mockReturnValueOnce(picked("first.md"))
    .mockReturnValueOnce(picked("empty.md"));
  await using screen = await render(<ReviewWorkbench />);
  await screen.getByRole("button", { name: "Add report", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const again = dialog.getByRole("button", { name: "Choose again" });
  await expect.element(dialog.getByText(/first\.md/u)).toBeVisible();
  await again.click();
  await expect
    .element(dialog.getByRole("alert"))
    .toHaveTextContent("A file is empty. Check again once writing finishes.");
  expect(dialog.getByRole("button", { name: "Import", exact: true }).query()).toBeNull();
  await expect.element(again).toBeEnabled();
  expect(bridge.requests("imports.commit")).toHaveLength(0);
});

it("opens pasted text from the review menu without a picker, folder watch, SSH or team join", async () => {
  using _locale = researchLocaleScope("en");
  using bridge = fixture([]);
  await using screen = await render(<ReviewWorkbench />);
  await screen.getByRole("button", { name: "Review menu" }).click();
  await page.getByRole("menuitem", { name: "Open by pasting text" }).click();
  const dialog = page.getByRole("dialog");
  await expect.element(dialog.getByRole("button", { name: "Choose files" })).toBeVisible();
  expect(dialog.getByRole("tab").all()).toHaveLength(0);
  expect(dialog.getByRole("button", { name: /teammate/u }).all()).toHaveLength(0);
  await dialog.getByRole("button", { name: "Paste text instead" }).click();
  await expect.element(dialog.getByRole("textbox")).toBeVisible();
  expect(bridge.chooseFiles).not.toHaveBeenCalled();
  expect(bridge.requests("imports.commit")).toHaveLength(0);
});

it("reopens the last offline project and preserves it when the open dialog is cancelled", async () => {
  using _locale = researchLocaleScope("ko");
  const last = report("테스트 전용", {}, { id: "prj-test" });
  using bridge = fixture([last], true, false, [], last.project.id);
  await using screen = await render(<ReviewWorkbench />);
  const home = screen.getByRole("button", { name: "검토 홈" });
  await expect.element(home).toBeVisible();
  await userEvent.keyboard("{Control>}o{/Control}");
  await vi.waitFor(() => expect(bridge.chooseFiles).toHaveBeenCalledOnce());
  await expect.element(home).toBeVisible();
  expect(page.getByRole("dialog").query()).toBeNull();
  await home.click();
  await expect
    .element(screen.getByRole("button", { name: last.project.name, exact: true }))
    .toBeVisible();
});

it("keeps the report archive, body search and opening in offline mode", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(1080, 700);
  const sample = report("속도 비교 검토", {}, { id: "sample-1", sample: true });
  const own = report("MoReD R76", {}, { id: "prj-own" });
  using bridge = fixture([sample, own], true, false, [
    { projectId: own.project.id, snippet: "재측정 결과" },
  ]);
  await using screen = await render(
    <div className="h-dvh">
      <ReviewWorkbench />
    </div>,
  );
  await expect.element(screen.getByRole("heading", { name: "보고서", exact: true })).toBeVisible();
  await expect.element(screen.getByRole("region", { name: "미분류" })).toBeVisible();
  expect(screen.container.textContent).not.toMatch(/비교 예제|검토할 문장을 선택해 주세요/u);
  await captureBoard("offline");
  const search = screen.getByRole("searchbox", { name: "보고서 검색" });
  await search.fill("재측정");
  await expect.element(screen.getByText("재측정 결과")).toBeVisible();
  expect(bridge.requests("reports.search").at(-1)?.input).toEqual({ query: "재측정" });
  await search.fill("");
  await screen.getByRole("button", { name: own.project.name, exact: true }).click();
  await vi.waitFor(() =>
    expect(bridge.call).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: own.project.id, method: "projects.resume" }),
    ),
  );
});

it.each(["sample", "statistics"])("keeps the %s start-home intent", async (intent) => {
  using _locale = researchLocaleScope("en");
  const sample = report("ML", {}, { id: "sample-1", sample: true });
  const stats = report("Statistics", {}, { id: "sample-stats-1", sample: true });
  using bridge = fixture([sample, stats]);
  await using _screen = await render(
    <ReviewWorkbench entry={{ projectId: undefined, intent, target: undefined }} />,
  );
  await vi.waitFor(() =>
    expect(bridge.call).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: intent === "sample" ? sample.project.id : stats.project.id,
        method: "projects.resume",
      }),
    ),
  );
});
