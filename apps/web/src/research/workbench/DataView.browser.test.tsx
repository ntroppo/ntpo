import { summarizeTable } from "../../../../../packages/research-workbench-core/src/tableBrief";
import "~/index.css";
import { EnvironmentId, ProjectId, ThreadId } from "@ntpo/contracts";
import { scopeProjectRef } from "@ntpo/client-runtime/environment";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import { researchLocaleScope } from "../harness.testkit";
import {
  emptyResume,
  type Workspace,
} from "../../../../../packages/research-workbench-core/src/model";
import { Reader, type Props } from "./Reader";
import { DataView } from "./DataView";
import { span } from "../../../../../packages/research-workbench-core/src/locators";
import type { Input } from "./client";

const create = vi.hoisted(() => vi.fn());
vi.mock("~/hooks/useHandleNewThread", () => ({ useNewThreadHandler: () => create }));
vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  readProject: () => ({ archivedAt: null }),
}));

const file = "latency_summary.csv";
const raw = "8.527649149857364";
const locator = { kind: "csv_cell", record: 56, column: 6 } as const;
const selection = { source: { file, locator }, snippet: raw };

it("renders a Korean Markdown table without losing source offsets or turning fenced text into a table", async () => {
  const text =
    "# 결과\r\n\r\n| 조건 | 지연 |\r\n| :--- | ---: |\r\n| 배치 8 | 12.3400 |\r\n\r\n원래 문장\n\n\x60\x60\x60\n| x | y |\n|---|---|\n| 1 | 2 |\n\x60\x60\x60";
  const readPassage = { current: null } as NonNullable<
    Parameters<typeof DataView>[0]["readPassage"]
  >;
  const file = {
    name: "보고서.md",
    kind: "markdown",
    sha: "test",
    mime: "text/markdown",
    size: text.length,
    encoding: "utf-8",
  } as const;
  await using screen = await render(
    <DataView
      file={file}
      data={{ text }}
      selected={null}
      filter=""
      hidden={[]}
      setFilter={() => {}}
      hide={() => {}}
      select={() => {}}
      readPassage={readPassage}
    />,
  );
  await expect.element(screen.getByRole("columnheader", { name: "조건" })).toBeVisible();
  expect(screen.getByRole("table").all()).toHaveLength(1);
  const cell = screen.getByRole("cell", { name: "12.3400" }).element();
  const node = [...cell.childNodes].find(
    (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.includes("12.3400"),
  )!;
  const range = document.createRange();
  const pos = node.textContent!.indexOf("12.3400");
  range.setStart(node, pos);
  range.setEnd(node, pos + 7);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  const start = text.indexOf("12.3400");
  expect(readPassage.current?.()).toEqual({
    source: { file: file.name, locator: span(text, start, start + 7) },
    text: "12.3400",
  });
  expect(screen.container.querySelector("[data-review=paper]")?.textContent).toBe(text);
});

function tableFixture(mixedUnits = false) {
  const rows = [
    ["workload", "latency", "device", "method", "session", "gain_pct", "unit"],
    ...Array.from({ length: 64 }, (_, i) => [
      "job-" + (i + 1),
      String(100 + i),
      "cpu",
      "baseline",
      String(i + 1),
      i === 54 ? raw : String(i),
      mixedUnits && !i ? "s" : "ms",
    ]),
  ];
  const text = rows.map((row) => row.join(",")).join("\n");
  const created = "2026-12-15";
  const version = "v1";
  const claim = "c1";
  const state: Workspace = {
    project: {
      id: "csv",
      name: "CSV",
      goal: "",
      phase: "review",
      due: "",
      primary: false,
      priority: 1,
      sample: true,
      archived: false,
      revision: 1,
      created,
      updated: created,
    },
    versions: [
      {
        id: version,
        seq: 1,
        hash: "v1",
        created,
        parent: null,
        files: [
          {
            name: file,
            kind: "csv",
            sha: "csv",
            encoding: "utf-8",
            mime: "text/csv",
            size: text.length,
          },
        ],
      },
    ],
    resume: { ...emptyResume, version, file, claim, selection },
    claims: [
      {
        id: claim,
        version,
        parent: "",
        kind: "comparison",
        quote: "Latency",
        text: "Latency",
        source: selection.source,
      },
    ],
    evidence: [
      {
        id: "e1",
        version,
        claim,
        file,
        role: "reference",
        locator: { kind: "csv_cell", record: 2, column: 2 },
        excerpt: "100",
        digest: "e1",
      },
    ],
    questions: [],
    replies: [],
    comparisons: [],
    decisions: [],
    plans: [],
    results: [],
    exports: [],
    handoffs: [],
    checkpoints: [],
  };
  const saved = vi.fn();
  const props: Props = {
    state,
    destination: null,
    orbit: undefined,
    flush: { current: null },
    warn: vi.fn(),
    notify: vi.fn(),
    onNew: vi.fn(),
    refresh: async () => {},
    task: async (work) => {
      await work();
    },
    run: async <T,>(method: string, input?: Input) => {
      if (method === "report.view") return null as T;
      if (method === "table.brief")
        return summarizeTable(rows, Array.isArray(input?.hidden) ? input.hidden : []) as T;
      if (method === "document") return { text, rows } as T;
      if (method === "projects.saveResume") {
        saved(input);
        return undefined as T;
      }
      throw Error(method);
    },
  };
  return {
    props,
    element: (
      <div className="flex h-[96vh] min-w-0 flex-col overflow-hidden" style={{ width: "96vw" }}>
        <Reader {...props} />
      </div>
    ),
    saved,
    flush: async () =>
      act(async () => {
        await props.flush.current!();
      }),
  };
}

it.each(["ko", "en"] as const)(
  "switches Markdown from the sources menu, keeps the exact quote and opens other files in reading mode (%s)",
  async (locale) => {
    using _locale = researchLocaleScope(locale);
    const ko = locale === "ko";
    await page.viewport(ko ? 360 : 896, 760);
    const { props, saved, flush } = tableFixture();
    const quote = "처리 시간이 짧다.";
    const text = "# 결과\n\n" + quote;
    const version = props.state.versions[0]!;
    version.files = ["report.md", "notes.md"].map((name) => ({
      name,
      sha: name,
      kind: "markdown",
      encoding: "utf-8",
      mime: "text/markdown",
      size: text.length,
    }));
    const ref = scopeProjectRef(EnvironmentId.make("local"), ProjectId.make("linked"));
    const draftId = DraftId.make("selection-draft");
    const threadId = ThreadId.make("selection-thread");
    const store = useComposerDraftStore.getState();
    store.setProjectDraftThreadId(ref, draftId, { threadId });
    create.mockResolvedValue({ draftId, threadId });
    Object.assign(props.state.project, {
      sample: false,
      linkedProjectId: ref.projectId,
      linkedEnvironmentId: ref.environmentId,
    });
    const source = { file: "report.md", locator: span(text, text.indexOf(quote), text.length) };
    props.state.claims = [{ ...props.state.claims[0]!, source, quote }];
    props.state.resume = {
      ...emptyResume,
      file: "report.md",
      claim: "c1",
      draft: "Latency",
      selection: { source, snippet: quote },
    };
    props.state.evidence = [];
    const run = props.run;
    props.run = async <T,>(method: string, input?: Input) =>
      method === "document"
        ? ({ text: input?.file === "report.md" ? text : "# 자료" } as T)
        : run<T>(method, input);
    try {
      await using screen = await render(<Reader {...props} />);
      const ask = screen.getByRole("button", { name: ko ? "AI에게 묻기" : "Ask AI" });
      const menu = screen.getByRole("button", { name: ko ? "검토 메뉴" : "Review menu" });
      const sources = page.getByRole("menuitem", { name: ko ? "자료 보기" : "View sources" });
      const open = page.getByRole("menuitem", { name: ko ? "원문 보기" : "View source" });
      const close = page.getByRole("menuitem", {
        name: ko ? "읽기로 돌아가기" : "Back to reading",
      });
      const paper = () => screen.container.querySelector<HTMLElement>("[data-review=paper]")!;
      await expect.element(screen.getByText(quote, { exact: true })).toBeVisible();
      expect(paper().innerText).not.toContain("# 결과");
      expect(ask.query()).toBeNull();
      menu.element().focus();
      await userEvent.keyboard("{ArrowDown}");
      await expect.element(sources).toHaveFocus();
      await userEvent.keyboard("{ArrowRight}");
      await expect.element(open).toBeVisible();
      open.element().focus();
      await userEvent.keyboard("{Enter}");
      await expect.element(menu).toHaveFocus();
      expect(paper().innerText).toBe(text);
      const range = document.createRange();
      range.setStart(paper().firstChild!, text.indexOf(quote));
      range.setEnd(paper().firstChild!, text.length);
      const rect = range.getBoundingClientRect();
      const bounds = paper().getBoundingClientRect();
      const y = rect.top - bounds.top + rect.height / 2;
      const drag = async (x: number) => {
        await userEvent.dragAndDrop(paper(), paper(), {
          sourcePosition: { x: rect.left - bounds.left + 1, y },
          targetPosition: { x, y },
        });
        await expect.element(ask).toBeVisible();
      };
      await drag(rect.right - bounds.left);
      expect(window.getSelection()?.toString()).toBe(quote);
      expect(
        screen.getByRole("button", { name: ko ? "근거 연결" : "Link evidence" }).query(),
      ).toBeNull();
      expect(
        screen.getByRole("button", { name: ko ? "선택 해제" : "Clear selection" }).query(),
      ).toBeNull();
      expect(create).not.toHaveBeenCalled();
      await userEvent.keyboard("{Escape}");
      await expect.element(ask).not.toBeInTheDocument();
      await drag(rect.right - bounds.left);
      await page.elementLocator(paper()).click({ position: { x: 3, y: 8 } });
      await expect.element(ask).not.toBeInTheDocument();
      await drag(rect.right - bounds.left);
      await screen.getByRole("button", { name: ko ? "메모 남기기" : "Add note" }).click();
      const editor = screen.getByRole("dialog", { name: ko ? "선택한 문장" : "Selected passage" });
      const question = "How many trials?";
      await editor.getByRole("textbox").fill(question);
      await editor.getByRole("button", { name: ko ? "질문" : "Question", exact: true }).click();
      await expect.element(editor.getByRole("textbox")).toHaveValue(question);
      await editor.getByRole("button", { name: ko ? "AI 대화로" : "Open in AI chat" }).click();
      await vi.waitFor(() =>
        expect(store.getComposerDraft(draftId)?.prompt).toBe(question + "\n\nreport.md\n" + quote),
      );
      await expect.element(editor).not.toBeInTheDocument();
      store.setPrompt(draftId, "");
      await drag(rect.right - bounds.left);
      await ask.click();
      await vi.waitFor(() =>
        expect(store.getComposerDraft(draftId)?.prompt).toContain("report.md\n" + quote),
      );
      await menu.click();
      await sources.click();
      await close.click();
      expect(paper().innerText).not.toContain("# 결과");
      expect(ask.query()).toBeNull();
      await flush();
      expect(saved.mock.calls.every(([input]) => input.draft === "Latency")).toBe(true);
      await screen.getByRole("button", { name: ko ? "검토 메뉴" : "Review menu" }).click();
      await page.getByRole("menuitem", { name: ko ? "검토" : "Review", exact: true }).click();
      await expect
        .element(screen.getByRole("button", { name: ko ? "검토 닫기" : "Close review" }))
        .toBeVisible();
      await menu.click();
      await sources.click();
      await open.click();
      expect(paper().getClientRects()).not.toHaveLength(0);
      expect(paper().innerText).toBe(text);
      await menu.click();
      await sources.click();
      await page.getByRole("menuitem", { name: "notes.md" }).click();
      await vi.waitFor(() => expect(paper()?.innerText.trim()).toBe("자료"));
      expect(ask.query()).toBeNull();
    } finally {
      store.clearDraftThread(draftId);
      create.mockReset();
    }
  },
);

function visibleSelection(grid: HTMLElement) {
  const cell = grid.querySelector<HTMLButtonElement>('[aria-current="true"]')!;
  expect(cell).not.toBeNull();
  const rect = cell.getBoundingClientRect();
  const box = grid.getBoundingClientRect();
  const pinned = grid.querySelector("th")!.getBoundingClientRect();
  expect(rect.left).toBeGreaterThanOrEqual(pinned.right - 1);
  expect(rect.right).toBeLessThanOrEqual(box.right + 1);
  expect(rect.top).toBeGreaterThanOrEqual(pinned.bottom - 1);
  expect(rect.bottom).toBeLessThanOrEqual(box.bottom + 1);
  return cell;
}

it.each([320, 1060])(
  "restores and jumps to the original column and record at %i px, keeping the exact value",
  async (width) => {
    using _locale = researchLocaleScope("ko");
    await page.viewport(width, 800);
    const { element, saved, flush } = tableFixture();
    await using screen = await render(element);
    await screen.getByRole("button", { name: /원본 표|Source table/ }).click();
    await expect.poll(() => !!screen.container.querySelector("[data-review=gridbox]")).toBe(true);
    const button = (name: string) => screen.getByRole("button", { name, exact: true });
    await expect.element(button("그래프")).toHaveAttribute("aria-expanded", "false");
    await expect.element(button("표시할 열")).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("checkbox").query()).toBeNull();
    expect(screen.getByRole("combobox", { name: "Y축" }).query()).toBeNull();
    const banner = screen.getByRole("group", { name: "선택한 부분" });
    expect(banner.element().textContent).toContain(file);
    expect(banner.element().textContent).toContain("56행");
    expect(banner.element().textContent).toContain("gain_pct");
    await banner.getByText("≈ 8.53").click();
    expect(banner.element().textContent).toContain(raw);
    const grid = screen.container.querySelector<HTMLElement>("[data-review=gridbox]")!;
    await vi.waitFor(() => expect(visibleSelection(grid).textContent).toBe("8.53"));
    if (width > 320) await page.viewport(320, 800);
    await vi.waitFor(() => expect(visibleSelection(grid).title).toBe(raw));
    grid.scrollTo(0, 0);
    await vi.waitFor(() => expect(grid.querySelector('[aria-current="true"]')).toBeNull());
    await button("해당 데이터 보기").click();
    await vi.waitFor(() => expect(visibleSelection(grid)).toBe(document.activeElement));
    expect(visibleSelection(grid).title).toBe(raw);
    await button("원래 자릿수 보기").click();
    await vi.waitFor(() => expect(visibleSelection(grid).textContent).toBe(raw));
    await button("소수점 줄이기").click();
    await button("latency").click();
    await button("latency ↑").click();
    const filter = screen.getByRole("textbox", { name: "행 필터" });
    await filter.fill("job-55");
    await button("해당 데이터 보기").click();
    await expect.element(filter).toHaveValue("job-55");
    await filter.fill("job-1");
    await button("필터 해제 후 보기").click();
    await expect.element(filter).toHaveValue("");
    await expect.element(button("latency ↓")).toBeVisible();
    await vi.waitFor(() => expect(visibleSelection(grid).title).toBe(raw));
    await flush();
    expect(saved).toHaveBeenLastCalledWith(expect.objectContaining({ selection, filter: "" }));
    await userEvent.keyboard("{Escape}");
    expect(banner.query()).toBeNull();
    expect(button("해당 데이터 보기").query()).toBeNull();
  },
);

it("keeps the column mask when a selected cell is hidden and prevents a new citation", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(1240, 830);
  const { element, saved, flush } = tableFixture();
  await using screen = await render(element);
  await screen.getByRole("button", { name: /원본 표|Source table/ }).click();
  await expect.poll(() => !!screen.container.querySelector("[data-review=gridbox]")).toBe(true);
  const button = (name: string) => screen.getByRole("button", { name, exact: true });
  await button("8.53").click();
  expect(button("근거 연결").query()).toBeNull();
  const actions = button("셀 메뉴");
  actions.element().focus();
  await userEvent.keyboard("{ArrowDown}");
  const link = page.getByRole("menuitem", { name: "근거 연결" });
  await expect.element(link).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(button("선택한 위치 근거로 추가")).toBeVisible();
  const existing = screen.container.querySelector("[data-review=source]")!;
  expect(existing.textContent).toContain("100");
  await button("표시할 열").click();
  const group = screen.getByRole("group", { name: "표시할 열" });
  const check = group.getByRole("checkbox", { name: "gain_pct" });
  await expect.element(check).toBeChecked();
  await group.getByText("gain_pct", { exact: true }).click();
  await expect.element(check).not.toBeChecked();
  expect(screen.getByRole("columnheader", { name: "gain_pct" }).query()).toBeNull();
  expect(button("선택한 위치 근거로 추가").query()).toBeNull();
  expect(button("해당 데이터 보기").query()).toBeNull();
  expect(screen.getByRole("group", { name: "선택한 부분" }).query()).toBeNull();
  expect(existing.textContent).toContain("100");
  await flush();
  expect(saved).toHaveBeenLastCalledWith(
    expect.objectContaining({ selection, hidden: { csv: [5] } }),
  );
  check.element().focus();
  await userEvent.keyboard(" ");
  await expect.element(check).toBeChecked();
  await expect.element(button("선택한 위치 근거로 추가")).toBeVisible();
  await expect.element(button("8.53")).toBeVisible();
});

it("returns focus from cell actions, opens notes, and clears the selection explicitly", async () => {
  using _locale = researchLocaleScope("en");
  await page.viewport(360, 800);
  const { element, saved, flush } = tableFixture();
  await using screen = await render(element);
  await screen.getByRole("button", { name: /원본 표|Source table/ }).click();
  await expect.poll(() => !!screen.container.querySelector("[data-review=gridbox]")).toBe(true);
  const actions = screen.getByRole("button", { name: "Cell actions" });
  await expect.element(actions).toBeVisible();
  actions.element().focus();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(page.getByRole("menuitem", { name: "Link evidence" })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(actions).toHaveFocus();
  await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
  await actions.click();
  await page.getByRole("menuitem", { name: "Notes · questions" }).click();
  const dialog = page.getByRole("dialog", { name: "Notes · questions" });
  await expect.element(dialog).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await expect.element(actions).toHaveFocus();
  await screen.getByRole("button", { name: "Clear selection" }).click();
  await expect.element(actions).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "8.53", exact: true })).toHaveFocus();
  await flush();
  expect(saved).toHaveBeenLastCalledWith(expect.objectContaining({ selection: null }));
});

it("asks about the exact, unrounded CSV value only through the connected menu", async () => {
  using _locale = researchLocaleScope("ko");
  const { props, element } = tableFixture();
  const ref = scopeProjectRef(EnvironmentId.make("local"), ProjectId.make("linked"));
  const draftId = DraftId.make("cell-draft");
  const threadId = ThreadId.make("cell-thread");
  const store = useComposerDraftStore.getState();
  store.setProjectDraftThreadId(ref, draftId, { threadId });
  create.mockResolvedValue({ draftId, threadId });
  Object.assign(props.state.project, {
    sample: false,
    linkedEnvironmentId: ref.environmentId,
    linkedProjectId: ref.projectId,
  });
  try {
    await using screen = await render(element);
    await screen.getByRole("button", { name: /원본 표|Source table/ }).click();
    await expect.poll(() => !!screen.container.querySelector("[data-review=gridbox]")).toBe(true);
    const actions = screen.getByRole("button", { name: "셀 메뉴" });
    await actions.click();
    expect(create).not.toHaveBeenCalled();
    await page.getByRole("menuitem", { name: "AI에게 묻기" }).click();
    await vi.waitFor(() =>
      expect(store.getComposerDraft(draftId)?.prompt).toContain(file + "\n" + raw),
    );
    await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
    expect(create).toHaveBeenCalledOnce();
  } finally {
    store.clearDraftThread(draftId);
    create.mockReset();
  }
});

it("adds a numeric cell as a claim in the embedded reader, not only offline", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(690, 600);
  const { props, saved, flush } = tableFixture();
  props.state.project.sample = false;
  props.state.claims = [];
  props.state.evidence = [];
  props.state.resume = { ...emptyResume, version: "v1", file, selection };
  const run = props.run;
  props.run = async <T,>(method: string, input?: Input) => {
    if (method !== "claims.observeCell") return run<T>(method, input);
    expect(input).toMatchObject({ version: "v1", file, record: 56, column: 6 });
    return "observed" as T;
  };
  await using screen = await render(<Reader {...props} />);
  await screen.getByRole("button", { name: /원본 표|Source table/ }).click();
  await screen.getByRole("button", { name: "주장으로 등록" }).click();
  await flush();
  expect(saved).toHaveBeenLastCalledWith(expect.objectContaining({ claim: "observed", selection }));
});

it("shows only clear and value for an archived cell", async () => {
  using _locale = researchLocaleScope("ko");
  const { props, element } = tableFixture();
  props.state.project.archived = true;
  await using screen = await render(element);
  await screen.getByRole("button", { name: /원본 표|Source table/ }).click();
  await expect.poll(() => !!screen.container.querySelector("[data-review=gridbox]")).toBe(true);
  await expect.element(screen.getByRole("button", { name: "선택 해제" })).toBeVisible();
  expect(screen.getByRole("button", { name: "셀 메뉴" }).query()).toBeNull();
  expect(screen.getByRole("button", { name: "주장으로 등록" }).query()).toBeNull();
  await screen.getByText("≈ 8.53").click();
  await expect.element(screen.getByText(raw, { exact: true })).toBeVisible();
});

it("renders a plot on request and selects the chart's Y column only on a point click", async () => {
  using _locale = researchLocaleScope("en");
  await page.viewport(1100, 800);
  const { element, saved, flush } = tableFixture();
  await using screen = await render(element);
  await screen.getByRole("button", { name: /원본 표|Source table/ }).click();
  await expect.poll(() => !!screen.container.querySelector("[data-review=gridbox]")).toBe(true);
  const graph = screen.getByRole("button", { name: "Graph" });
  await graph.click();
  const y = screen.getByRole("combobox", { name: "Y axis" });
  await expect.element(y).toHaveTextContent("latency");
  const last = screen.container.querySelector("[data-review=plot] g:last-child rect")!;
  await page.elementLocator(last).click();
  const grid = screen.container.querySelector<HTMLElement>("[data-review=gridbox]")!;
  await vi.waitFor(() => expect(visibleSelection(grid).textContent).toBe("163"));
  await flush();
  expect(saved).toHaveBeenLastCalledWith(
    expect.objectContaining({
      selection: {
        source: { file, locator: { kind: "csv_cell", record: 65, column: 2 } },
        snippet: "163",
      },
    }),
  );
  await y.click();
  await screen.getByRole("option", { name: "gain_pct" }).click();
  await graph.click();
  expect(screen.container.querySelector("[data-review=plot]")).toBeNull();
  await graph.click();
  await expect.element(y).toHaveTextContent("gain_pct");
  await screen.getByRole("button", { name: "View data", exact: true }).click();
  expect(visibleSelection(grid).textContent).toBe("163");
  await screen.getByRole("button", { name: "Visible columns" }).click();
  await screen.getByRole("checkbox", { name: "gain_pct" }).click();
  await expect.element(screen.getByText("Choose visible columns for chart axes.")).toBeVisible();
  expect(screen.container.querySelector("[data-review=plot]")).toBeNull();
});

it("keeps the unit guard when the unit column is hidden", async () => {
  using _locale = researchLocaleScope("ko");
  const { element } = tableFixture(true);
  await using screen = await render(element);
  await screen.getByRole("button", { name: /원본 표|Source table/ }).click();
  await expect.poll(() => !!screen.container.querySelector("[data-review=gridbox]")).toBe(true);
  await screen.getByRole("button", { name: "표시할 열" }).click();
  await screen.getByRole("checkbox", { name: "unit" }).click();
  await screen.getByRole("button", { name: "그래프" }).click();
  await expect
    .element(screen.getByText("단위가 달라요. 같은 단위만 필터링해 주세요."))
    .toBeVisible();
  expect(screen.container.querySelector("[data-review=plot]")).toBeNull();
});

it("summarizes a plotted column only when its cells share one unit", async () => {
  using _locale = researchLocaleScope("ko");
  const table = {
    name: "latency.csv",
    kind: "csv",
    sha: "test",
    mime: "text/csv",
    size: 1,
    encoding: "utf-8",
  } as const;
  const view = (second: string) => (
    <DataView
      key={second}
      file={table}
      data={{
        text: "",
        rows: [
          ["model", "latency"],
          ["A", "10 ms"],
          ["B", second],
        ],
      }}
      selected={null}
      filter=""
      hidden={[]}
      setFilter={() => {}}
      hide={() => {}}
      select={() => {}}
    />
  );
  await using screen = await render(view("30 ms"));
  const stats = () => screen.container.querySelector("[data-review=plot-stats]");
  await screen.getByRole("button", { name: "그래프", exact: true }).click();
  await expect.poll(() => stats()?.textContent).toContain("20 ± 14.1 ms");
  await screen.rerender(view("1 s"));
  await screen.getByRole("button", { name: "그래프", exact: true }).click();
  await expect.poll(() => screen.container.querySelector("[data-review=plot]")).not.toBeNull();
  expect(stats()).toBeNull();
});
