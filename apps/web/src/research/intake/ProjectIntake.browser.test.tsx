import { EnvironmentId, ProjectId } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { researchLocaleScope } from "../harness.testkit";
import { homeProjectKey } from "../home/homeProject";
import { ProjectIntake } from "./ProjectIntake";
import { classify, extract, seriesFor, handover } from "./evidence";
import "~/index.css";

const spies = vi.hoisted(() => ({
  read: vi.fn(),
  save: vi.fn(),
  list: vi.fn(),
  open: vi.fn(),
  canWrite: vi.fn(() => true),
}));
vi.mock("./files", () => ({
  readSources: spies.read,
  saveHandover: spies.save,
  listHandovers: spies.list,
  readHandover: spies.open,
}));
vi.mock("~/state/environments", async (original) => ({
  ...(await original<typeof import("~/state/environments")>()),
  useEnvironmentIdentities: () => [],
}));
vi.mock("~/state/session", async (original) => ({
  ...(await original<typeof import("~/state/session")>()),
  useEnvironmentScope: spies.canWrite,
}));
vi.mock("~/state/queries", async (original) => ({
  ...(await original<typeof import("~/state/queries")>()),
  useProjectPathSearch: ({ query }: { query: string }) => ({
    entries: [
      "data.csv",
      "id_rsa",
      "notes.md",
      ".env",
      "notes.pdf",
      "model.py",
      "chart.png",
      "model.pt",
      "credentials.json",
    ]
      .filter((path) => path.includes(query))
      .map((path) => ({ kind: "file", path })),
  }),
}));

const project = {
  id: ProjectId.make("proj"),
  title: "연구",
  environmentId: EnvironmentId.make("lab"),
  workspaceRoot: "/work",
  repositoryIdentity: null,
  defaultModelSelection: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  scripts: [],
};
it("reads only chosen records and separates saving from drafting", async () => {
  using _locale = researchLocaleScope("ko");
  const draft = vi.fn();
  spies.read.mockImplementation(async (_, files) => ({
    files,
    findings: extract("data.csv", "id,delay\n1,180ms\n2,125ms").findings,
    skipped: [],
    partial: [],
  }));
  spies.save.mockResolvedValue(".ntpo/research/handovers/study.md");
  await using screen = await render(
    <ProjectIntake
      projects={[project]}
      selected=""
      hasQuestion={false}
      onAdd={vi.fn()}
      onDraft={draft}
    />,
  );
  await screen.getByRole("button", { name: "기존 연구 이어가기" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("data.csv").click();
  await dialog.getByRole("button", { name: "기록 분석" }).click();
  await expect.element(dialog.getByText("55ms 감소")).toBeVisible();
  const memo = dialog.getByText("내 메모", { exact: true });
  const preview = dialog.getByText("저장할 내용 미리보기");
  await expect.element(memo).toBeVisible();
  await expect.element(preview).toBeVisible();
  expect(dialog.getByRole("textbox", { name: "내 메모" }).query()).toBeNull();
  await expect.element(dialog.getByText(/## 추천 역할/)).not.toBeVisible();
  await expect.element(dialog.getByText(/새 Markdown 파일/)).not.toBeVisible();
  expect(dialog.getByText("자료에 맞는 추천 역할").query()).toBeNull();
  expect(spies.read.mock.calls[0]?.[1]).toEqual([
    { path: "data.csv", category: "records", readable: true },
  ]);
  expect(spies.save).not.toHaveBeenCalled();
  await memo.click();
  await dialog.getByRole("textbox", { name: "내 메모" }).fill("조건 확인");
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "기존 연구 이어가기" }).click();
  expect(spies.read).toHaveBeenCalledTimes(1);
  await dialog.getByText("data.csv").click();
  await dialog.getByRole("button", { name: "기록 분석" }).click();
  await expect.element(dialog.getByText("내용 있음")).toBeVisible();
  expect(dialog.getByRole("textbox", { name: "내 메모" }).query()).toBeNull();
  await memo.click();
  await expect.element(dialog.getByRole("textbox", { name: "내 메모" })).toHaveValue("조건 확인");
  await memo.click();
  await preview.click();
  await expect.element(dialog.getByText(/새 Markdown 파일/)).toBeVisible();
  const source = dialog.getByText(/## 추천 역할/);
  await expect.element(source).toBeVisible();
  const contents = source.element().textContent ?? "";
  expect(contents).toContain("조건 확인");
  expect(contents).toContain("data.csv:3");
  await userEvent.keyboard("{Enter}");
  await expect.element(source).not.toBeVisible();
  await dialog.getByRole("button", { name: "보고서 저장" }).click();
  await expect.element(dialog.getByRole("button", { name: "저장됨" })).toBeVisible();
  expect(spies.save).toHaveBeenCalledWith(
    { environmentId: project.environmentId, cwd: "/work" },
    contents,
  );
  expect(draft).not.toHaveBeenCalled();
  await dialog.getByRole("button", { name: "AI 검토 질문 작성" }).click();
  expect(draft).toHaveBeenCalledWith(homeProjectKey(project), expect.stringContaining(contents));
});

it("only offers readable sources for search, group selection and analysis", async () => {
  using _locale = researchLocaleScope("en");
  spies.read.mockReset().mockImplementation(async (_, files) => ({
    files,
    findings: [],
    skipped: [],
    partial: [],
  }));
  const { innerWidth, innerHeight } = window;
  spies.canWrite.mockReturnValue(false);
  try {
    await using screen = await render(
      <ProjectIntake
        projects={[
          project,
          {
            ...project,
            title: "Other study",
            id: ProjectId.make("other"),
            workspaceRoot: "/other",
          },
        ]}
        selected=""
        hasQuestion
        onAdd={vi.fn()}
        onDraft={vi.fn()}
      />,
    );
    await screen.getByRole("button", { name: "Continue existing research" }).click();
    const dialog = page.getByRole("dialog");
    const search = dialog.getByRole("searchbox", { name: "Find sources" });
    const analyze = dialog.getByRole("button", { name: "Analyze records" });
    await expect.element(search).toBeVisible();
    expect(dialog.element().textContent).not.toMatch(
      /notes\.pdf|model\.py|chart\.png|model\.pt|credentials\.json|Path only|Code & environment|Figures|Data & models/,
    );
    expect(dialog.getByRole("checkbox").elements()).toHaveLength(2);
    await document.fonts.ready;
    for (const width of [1040, 360, 320]) {
      await page.viewport(width, width === 1040 ? 810 : 760);
      expect(search.element().clientWidth).toBeGreaterThan(210);
      expect(analyze.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(36);
      expect(dialog.element().scrollWidth).toBe(dialog.element().clientWidth);
    }
    await search.fill(".pdf");
    await expect.element(dialog.getByText(/No readable files/)).toBeVisible();
    expect(dialog.getByRole("checkbox").elements()).toHaveLength(0);
    expect(dialog.getByRole("button", { name: "Select group" }).query()).toBeNull();
    await expect.element(dialog.getByRole("button", { name: "Saved reports" })).toBeEnabled();
    await expect.element(analyze).toBeDisabled();
    await search.fill("notes");
    const group = dialog.getByRole("button", { name: "Select group" });
    await group.click();
    const note = dialog.getByRole("checkbox", { name: "notes.md" });
    await expect.element(note).toBeChecked();
    await userEvent.keyboard("{Tab}");
    await expect.element(note).toHaveFocus();
    await userEvent.keyboard(" ");
    await expect.element(analyze).toBeDisabled();
    await userEvent.keyboard(" ");
    await search.fill("data");
    await expect.element(dialog.getByText("Selected 1 / 24")).toBeVisible();
    expect(spies.read).not.toHaveBeenCalled();
    await analyze.click();
    expect(spies.read).toHaveBeenCalledTimes(1);
    expect(spies.read.mock.calls[0]?.[1]).toEqual([
      { path: "notes.md", category: "notes", readable: true },
    ]);
    await expect.element(dialog.getByText("This project is read-only.")).toBeVisible();
    await expect.element(dialog.getByText(/Finish your existing Home question/)).toBeVisible();
    await expect.element(dialog.getByRole("button", { name: "Save report" })).toBeDisabled();
    await expect.element(dialog.getByRole("button", { name: "Draft AI review" })).toBeDisabled();
    await dialog.getByRole("button", { name: "Reselect files" }).click();
    await expect.element(dialog.getByText("Selected 1 / 24")).toBeVisible();
    await dialog.getByRole("combobox", { name: "Research folder" }).click();
    await page.getByRole("option", { name: /Other study/ }).click();
    await expect.element(search).toHaveValue("");
    await expect.element(analyze).toBeDisabled();
    await expect.element(dialog.getByText("Selected 0 / 24")).toBeVisible();
  } finally {
    spies.canWrite.mockReturnValue(true);
    await page.viewport(innerWidth, innerHeight);
  }
});

it("keeps provenance and units separate and filters unsupported or private paths", () => {
  for (const path of [
    "../a.txt",
    "secrets.json",
    "a/.git/config.md",
    "credentials.json",
    "private/log.csv",
    "/data.txt",
  ])
    expect(classify({ path, kind: "file" })).toBeNull();
  expect(classify({ path: "paper.pdf", kind: "file" })?.readable).toBe(false);
  const rows = extract("results.jsonl", '{"t":"1s","secret":{"t":"2s"}}\nbroken\n{"t":"2ms"}');
  expect(rows.partial).toBe(true);
  const notes = extract("notes.md", "intro\n가설: 캐시\n판단: ![img](remote)\n질문: password=123");
  const report = {
    files: [],
    findings: [...rows.findings, ...notes.findings],
    partial: [],
    skipped: [],
  };
  expect([...seriesFor(report).keys()]).toEqual(["t · s", "t · ms"]);
  const md = handover(report, true, "");
  expect(md).toContain("캐시 (notes.md:2)");
  expect(md).not.toMatch(/password|2s|!\[img\]/);
  expect(extract("data.log", "a=5\n".repeat(100)).findings).toHaveLength(80);
});

it("opens a saved report as text and preserves an existing question", async () => {
  using _locale = researchLocaleScope("ko");
  const name = "2026-12-13-112001-6a8f4721-488c-4d80-b4f6-e869982c2397.md";
  spies.list.mockResolvedValue([name]);
  spies.open.mockResolvedValue("판단 기록 <b>plain text</b>");
  await using screen = await render(
    <ProjectIntake
      projects={[project]}
      selected=""
      hasQuestion
      onAdd={vi.fn()}
      onDraft={vi.fn()}
    />,
  );
  await screen.getByRole("button", { name: "기존 연구 이어가기" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "저장한 보고서" }).click();
  await dialog.getByRole("button", { name: /2026-12-13/ }).click();
  await expect.element(dialog.getByText("판단 기록 <b>plain text</b>")).toBeVisible();
  await expect.element(dialog.getByRole("button", { name: "AI 검토 질문 작성" })).toBeDisabled();
  await dialog.getByRole("button", { name: "보고서 목록" }).click();
  await dialog.getByRole("button", { name: "자료 선택으로" }).click();
  await expect.element(dialog.getByText("data.csv")).toBeVisible();
});
