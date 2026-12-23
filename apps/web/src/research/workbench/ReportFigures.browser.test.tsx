import "~/index.css";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { researchLocaleScope } from "../harness.testkit";
import { ReviewWorkbench } from "./App";
import { Bars, ReportFigures } from "./ReportFigures";
import { captureBoard } from "../shell/researchBoard.testkit";
import { publishReviews } from "./directory";
import {
  emptyResume,
  type Command,
  type Workspace,
} from "../../../../../packages/research-workbench-core/src/model";
import { reviewOrbit } from "../../../../../packages/research-workbench-core/src/loop";
import { span } from "../../../../../packages/research-workbench-core/src/locators";
import { summarizeTable } from "../../../../../packages/research-workbench-core/src/tableBrief";

function fixture(withArticle: boolean, firstSave?: Promise<void>) {
  const created = "2026-12-19";
  const csv = {
    name: "timings.csv",
    sha: "csv",
    kind: "csv",
    mime: "text/csv",
    size: 520,
    encoding: "utf-8",
  } as const;
  const article = {
    ...csv,
    name: "report.md",
    sha: "md",
    kind: "markdown",
    mime: "text/markdown",
  } as const;
  const project = {
    id: "report1",
    name: "MoReD R76 · 속도와 정확도",
    goal: "",
    phase: "review",
    due: "",
    primary: false,
    priority: 1,
    sample: false,
    archived: false,
    revision: 1,
    created,
    updated: created,
  } as const;
  const state: Workspace = {
    project,
    versions: [
      {
        id: "v1",
        seq: 1,
        hash: "hash",
        created,
        parent: null,
        files: withArticle ? [article, csv] : [csv],
      },
    ],
    resume: { ...emptyResume, version: "v1", file: csv.name, scroll: 840 },
    claims: [],
    evidence: [],
    comparisons: [],
    decisions: [],
    questions: [],
    replies: [],
    plans: [],
    checkpoints: [],
    exports: [],
    results: [],
    handoffs: [],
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
  const methods = [
    ["Dense", "208.74", "202.64", "261.51"],
    ["ToMe", "229.79", "223.04", "284.39"],
    ["ToSA + DA", "287.45", "281.06", "344.91"],
    ["ToSA + LDE", "261.07", "254.03", "314.77"],
    ["Dense + LDE + DLC", "208.26", "202.67", "260.95"],
    ["MoReD", "204.39", "197.59", "258.61"],
  ];
  const rows = [
    ["workload", "method", "n", "repeats", "e2e_mean_ms", "e2e_p50_ms", "e2e_p95_ms"],
    ...Array.from({ length: 8 }, (_, n) =>
      methods.map(([method, ...rest]) => [
        n ? "Test " + n : "General",
        method ?? "",
        "400",
        "3",
        ...rest,
      ]),
    ).flat(),
  ];
  const sentence = "같은 입력 400개로 각 방법의 처리 시간을 세 번씩 측정했어요.";
  const text = "# " + project.name + "\n\n" + sentence;
  const source = { file: article.name, locator: span(text, text.indexOf(sentence), text.length) };
  const call = vi.fn(async ({ method, input }: Command) => {
    let data: unknown;
    switch (method) {
      case "passages.save": {
        await firstSave;
        const id = String(input.id ?? "n1");
        state.passages = [{ ...input, id } as NonNullable<Workspace["passages"]>[number]];
        data = id;
        break;
      }
      case "passages.remove":
        state.passages = [];
        data = input.id;
        break;
      case "evidence.resolve":
        data = { text: "208.74", source: state.evidence[0] };
        break;
      case "projects.home":
        data = [{ project, orbit, review: 0, reasons: [], bytes: 0 }];
        break;
      case "projects.resume":
        data = state;
        break;
      case "loops.snapshot":
        data = [];
        break;
      case "table.brief":
        data = summarizeTable(rows);
        break;
      case "document":
        data = input.file === article.name ? { text } : { text: "", rows };
        break;
      default:
        data = null;
    }
    return { ok: true, revision: 1, data };
  });
  vi.stubGlobal("reviewBridge", { offline: false, call, onClose: () => () => {} });
  return {
    project,
    state,
    sentence,
    source,
    call,
    rowsRead: () =>
      call.mock.calls.filter(([c]) => c.method === "document" && c.input.file === csv.name).length,
  };
}

it.each([true, false])(
  "opens a 48-row archive as a visual report, defers the original grid (Markdown %s)",
  async (withArticle) => {
    using _locale = researchLocaleScope("ko");
    const dark = document.documentElement.classList.contains("dark");
    const { project, rowsRead } = fixture(withArticle);
    try {
      document.documentElement.classList.add("dark");
      await page.viewport(1100, 810);
      await using screen = await render(
        <div className="h-dvh">
          <ReviewWorkbench
            tabs
            entry={{ projectId: project.id, intent: undefined, target: undefined }}
          />
        </div>,
      );
      await expect.element(screen.getByRole("link", { name: "보고서 목록" })).toBeVisible();
      await expect
        .element(screen.getByRole("link", { name: project.name }))
        .toHaveAttribute("data-workspace-link", "current");
      await expect.element(screen.getByRole("heading", { name: project.name })).toBeVisible();
      await expect.element(screen.getByText("2.08%")).toBeVisible();
      const condition = screen.getByRole("combobox", { name: "실험 조건" });
      const metric = screen.getByRole("combobox", { name: "지표" });
      await expect.element(metric).toHaveTextContent("평균 처리 시간");
      await expect.element(condition).toHaveTextContent("General");
      const raw = screen.getByRole("button", { name: /원본 표.*48행/ });
      await expect.element(raw).toHaveAttribute("aria-expanded", "false");
      expect(rowsRead()).toBe(0);
      await captureBoard(withArticle ? "report-ab" : "report-csv");
      await metric.click();
      await page.getByRole("option", { name: "P95" }).click();
      await expect.element(screen.getByText("258.61 ms", { exact: true })).toBeVisible();
      await condition.click();
      await page.getByRole("option", { name: "Test 3", exact: true }).click();
      await expect.element(condition).toHaveTextContent("Test 3");
      await raw.click();
      await expect.element(screen.getByPlaceholder("행 필터")).toBeVisible();
      expect(rowsRead()).toBe(1);
      await expect.element(screen.getByText("258.61 ms", { exact: true })).toBeVisible();
      await raw.click();
      await expect.element(screen.getByPlaceholder("행 필터")).not.toBeInTheDocument();
      await page.viewport(390, 850);
      await expect.element(raw).toBeVisible();
      const pane = screen.container.querySelector('[data-review="content"]')!;
      expect(pane.scrollWidth).toBeLessThanOrEqual(pane.clientWidth);
      if (!withArticle) await captureBoard("report-narrow");
    } finally {
      document.documentElement.classList.toggle("dark", dark);
      vi.unstubAllGlobals();
      publishReviews([]);
    }
  },
);

it.each([390, 1100])(
  "keeps evidence inline and anchors a dragged passage at %i px",
  async (width) => {
    using _locale = researchLocaleScope("ko");
    const dark = document.documentElement.classList.contains("dark");
    const pending = Promise.withResolvers<void>();
    const { state, project, sentence, source, call } = fixture(true, pending.promise);
    state.claims = [
      {
        version: "v1",
        id: "c",
        text: sentence,
        quote: sentence,
        source,
        kind: "observation",
        parent: "",
      },
    ];
    state.evidence = [
      {
        version: "v1",
        id: "e",
        claim: "c",
        role: "support",
        file: "timings.csv",
        locator: { kind: "csv_cell", record: 2, column: 5 },
        excerpt: "208.74",
        digest: "d",
      },
    ];
    try {
      document.documentElement.classList.toggle("dark", width === 1100);
      await page.viewport(width, 830);
      await using screen = await render(
        <div className="h-dvh">
          <ReviewWorkbench
            tabs
            entry={{ projectId: project.id, intent: undefined, target: undefined }}
          />
        </div>,
      );
      const button = (name: string) => screen.getByRole("button", { name, exact: true });
      await expect.element(button("근거 1개")).toHaveAttribute("aria-expanded", "false");
      expect(button("채택").query()).toBeNull();
      await button("근거 1개").click();
      const link = screen.getByRole("button", { name: /timings.csv.*208.74/ });
      await expect.element(link).toBeVisible();
      const drag = async () => {
        const paper = screen.container.querySelector<HTMLElement>("[data-review=paper]")!;
        const node = paper.querySelector('[data-line="3"]')!.firstChild!;
        const range = document.createRange();
        range.setStart(node, 0);
        range.setEnd(node, sentence.length);
        const rects = range.getClientRects();
        const box = paper.getBoundingClientRect();
        const first = rects[0]!,
          last = rects[rects.length - 1]!;
        await userEvent.dragAndDrop(paper, paper, {
          sourcePosition: {
            x: first.left - box.left + 1,
            y: first.top - box.top + first.height / 2,
          },
          targetPosition: { x: last.right - box.left - 1, y: last.top - box.top + last.height / 2 },
        });
        await expect.element(button("질문 남기기")).toBeVisible();
        expect(window.getSelection()?.toString()).toBe(sentence);
      };
      await drag();
      const popup = screen.getByRole("group", { name: "선택한 문장" });
      expect(popup.element().getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
      expect(popup.element().getBoundingClientRect().right).toBeLessThanOrEqual(width);
      await captureBoard("reading-select-" + width);
      await button("질문 남기기").click();
      const input = screen.getByRole("textbox", { name: "질문" });
      await expect.element(input).toHaveFocus();
      await expect.element(button("저장")).toBeDisabled();
      await input.fill("첫 번째 측정에 준비 시간도 포함했나요?");
      const composer = screen.getByRole("dialog", { name: "선택한 문장" });
      await expect.element(composer.getByRole("button", { name: "AI 대화로" })).toBeEnabled();
      await captureBoard("reading-question-" + width);
      await composer.getByRole("button", { name: "메모" }).click();
      await expect
        .element(composer.getByRole("textbox", { name: "메모" }))
        .toHaveValue("첫 번째 측정에 준비 시간도 포함했나요?");
      await composer.getByRole("button", { name: "질문" }).click();
      const save = button("저장");
      const buttonWidth = save.element().getBoundingClientRect().width;
      await save.click();
      await expect.element(save).toHaveAttribute("aria-busy", "true");
      await expect.element(save).toBeDisabled();
      await expect.element(composer.getByRole("button", { name: "AI 대화로" })).toBeDisabled();
      expect(save.element().getBoundingClientRect().width).toBe(buttonWidth);
      expect(screen.getByText("✓ 질문을 저장했어요.").query()).toBeNull();
      pending.resolve();
      await expect.element(screen.getByText("✓ 질문을 저장했어요.")).toBeVisible();
      await expect
        .element(screen.getByText("첫 번째 측정에 준비 시간도 포함했나요?"))
        .toBeVisible();
      expect(state.passages?.[0]).toMatchObject({ kind: "question", source, quote: sentence });
      await button("수정").click();
      await input.fill("준비 시간 포함 여부 확인");
      await userEvent.keyboard("{ControlOrMeta>}{Enter}{/ControlOrMeta}");
      await expect.element(screen.getByText("준비 시간 포함 여부 확인")).toBeVisible();
      await button("삭제").click();
      await button("삭제 확인").click();
      await expect.element(button("수정")).not.toBeInTheDocument();
      await drag();
      await button("메모 남기기").click();
      const memo = screen.getByRole("textbox", { name: "메모" });
      await memo.fill("다음 실험에서는 준비 시간을 분리해 측정하기");
      await button("저장").click();
      await expect
        .element(screen.getByText("다음 실험에서는 준비 시간을 분리해 측정하기"))
        .toBeVisible();
      expect(state.passages?.[0]).toMatchObject({ kind: "memo", source, quote: sentence });
      expect(
        call.mock.calls.some(([c]) => c.method === "claims.decide" || c.method === "claims.create"),
      ).toBe(false);
      await captureBoard("reading-memo-" + width);
      await link.click();
      await expect.element(screen.getByPlaceholder("행 필터")).toBeVisible();
      expect(
        call.mock.calls.some(([c]) => c.method === "evidence.resolve" && c.input.id === "e"),
      ).toBe(true);
    } finally {
      document.documentElement.classList.toggle("dark", dark);
      vi.unstubAllGlobals();
      publishReviews([]);
    }
  },
);

function figure(rows: string[][], onPoint = vi.fn()) {
  const file = {
    name: "sweep.csv",
    sha: "sweep",
    kind: "csv",
    mime: "text/csv",
    size: 64,
    encoding: "utf-8",
  } as const;
  return (
    <div className="w-[44rem] max-w-full bg-background p-4 text-foreground">
      <ReportFigures
        entry={{ file, summary: summarizeTable(rows) }}
        version="v1"
        run={async () => {
          throw new Error("The source table stays closed");
        }}
        refreshing={false}
        inline={false}
        expanded=""
        onExpand={() => {}}
        renderTable={() => null}
        onPoint={onPoint}
      />
    </div>
  );
}
const barsIn = (container: Element) =>
  page.elementLocator(container.querySelector("[data-review=bars]")!);

it("jumps from a single-metric bar to its CSV cell and reads out the change from the baseline", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(800, 700);
  const onPoint = vi.fn();
  await using screen = await render(
    figure(
      [
        ["method", "latency_ms"],
        ["Dense", "20"],
        ["ToMe", "22"],
        ["MoReD", "19"],
      ],
      onPoint,
    ),
  );
  const bars = barsIn(screen.container);
  const names = bars
    .getByRole("button")
    .elements()
    .map((button) => button.textContent);
  expect(names).toEqual(["Dense20", "ToMe22", "MoReD19"]);
  for (const value of ["20", "22", "19"])
    await expect.element(bars.getByText(value, { exact: true })).toBeVisible();
  const widths = Array.from(
    screen.container.querySelectorAll("[data-bar]"),
    (bar) => bar.getBoundingClientRect().width,
  );
  expect(widths[2]! / widths[1]!).toBeCloseTo(19 / 22, 2);
  expect(screen.container.querySelector("[data-zero-line]")).toBeNull();
  expect(screen.getByRole("group", { name: "모든 지표" }).query()).toBeNull();

  await bars.getByRole("button", { name: /ToMe/ }).hover();
  await expect.element(bars.getByText("ToMe · 22 ms")).toBeVisible();
  await expect.element(bars.getByText("Dense 대비 +10.00% (+2 ms)")).toBeVisible();
  await captureBoard("bars-hover");
  await bars.getByRole("button", { name: /MoReD/ }).click();
  await expect.element(bars.getByText("Dense 대비 \u22125.00% (\u22121 ms)")).toBeVisible();
  expect(onPoint).toHaveBeenCalledExactlyOnceWith("sweep.csv", 4, 2);

  await bars.getByRole("button", { name: /MoReD/ }).unhover();
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  await expect.element(bars.getByRole("button", { name: /ToMe/ })).toHaveFocus();
  await expect.element(bars.getByText("Dense 대비 +10.00% (+2 ms)")).toBeVisible();
});

it("compares with the smallest value when no baseline row exists and keeps the exact reading", async () => {
  using _locale = researchLocaleScope("en");
  await using screen = await render(
    <Bars
      chart={{
        file: "sweep.csv",
        label: "score",
        points: [
          { label: "A", value: 8.527649149857364, accent: false },
          { label: "B", value: 4, accent: false },
        ],
      }}
    />,
  );
  await screen.getByText("8.53", { exact: true }).hover();
  await expect.element(screen.getByText("A · 8.527649149857364")).toBeVisible();
  await expect.element(screen.getByText("vs. Minimum +113.19% (+4.53)")).toBeVisible();
  await screen.getByText("4", { exact: true }).hover();
  await expect.element(screen.getByText("Smallest value")).toBeVisible();
  expect(screen.getByRole("button").query()).toBeNull();
});

it("grows mixed-sign bars away from a shared zero line", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(800, 700);
  await using screen = await render(
    figure([
      ["method", "gain"],
      ["A", "-4"],
      ["B", "12"],
      ["C", "0"],
    ]),
  );
  const box = (selector: string) =>
    Array.from(screen.container.querySelectorAll(selector), (node) => node.getBoundingClientRect());
  const zeros = box("[data-zero-line]");
  expect(zeros).toHaveLength(3);
  const zero = zeros[0]!.left;
  expect(box('[data-bar="negative"]')[0]!.right).toBeCloseTo(zero, 0);
  expect(box('[data-bar="positive"]')[0]!.left).toBeCloseTo(zero, 0);
  const tick = box('[data-tick="0"]')[0]!;
  expect(tick.left + tick.width / 2).toBeCloseTo(zero, 0);
  // A ratio against a negative minimum would mislead, so only the distance is shown.
  await barsIn(screen.container).getByRole("button", { name: /B/ }).hover();
  await expect.element(screen.getByText("최솟값 대비 +16", { exact: true })).toBeVisible();
  await captureBoard("bars-signed");
});

it("switches the main chart from the overview of every metric", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(800, 800);
  const onPoint = vi.fn();
  await using screen = await render(
    figure(
      [
        ["method", "latency_ms", "accuracy_%", "gain"],
        ["Dense", "20", "81.5", "0"],
        ["ToMe", "22", "79.25", "-3"],
        ["MoReD", "19", "81", "5"],
      ],
      onPoint,
    ),
  );
  const cards = screen.getByRole("group", { name: "모든 지표" });
  const latency = cards.getByRole("button", { name: /latency_ms/ });
  const accuracy = cards.getByRole("button", { name: /accuracy_%/ });
  expect(cards.getByRole("button").elements()).toHaveLength(3);
  await expect.element(latency).toHaveAttribute("aria-pressed", "true");
  expect(accuracy.element().textContent).toContain("79.25 → 81.5 %");
  await accuracy.click();
  await expect.element(accuracy).toHaveAttribute("aria-pressed", "true");
  await expect.element(latency).toHaveAttribute("aria-pressed", "false");
  await expect
    .element(screen.getByRole("combobox", { name: "지표" }))
    .toHaveTextContent("accuracy_%");
  const bar = barsIn(screen.container).getByRole("button", { name: /ToMe.*79.25/ });
  await bar.click();
  expect(onPoint).toHaveBeenCalledExactlyOnceWith("sweep.csv", 3, 3);
  await expect.element(screen.getByText("Dense 대비 \u22122.76% (\u22122.25 %p)")).toBeVisible();
  await captureBoard("bars-overview");
});

it.each(["ko", "en"] as const)(
  "never names a bar like the source table toggle (%s)",
  async (locale) => {
    using _locale = researchLocaleScope(locale);
    await using screen = await render(
      figure([
        ["method", "latency_ms", "gain"],
        ["Dense", "20", "1"],
        ["MoReD", "19", "2"],
      ]),
    );
    await expect
      .element(screen.getByRole("button", { name: /원본 표|Source table/ }))
      .toHaveAttribute("aria-expanded", "false");
  },
);
