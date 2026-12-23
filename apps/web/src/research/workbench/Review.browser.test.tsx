import { it, expect, vi } from "vite-plus/test";
import "~/index.css";
import { act, render } from "../../../test/render";
import { researchLocaleScope } from "../harness.testkit";
import { labels } from "../../../../../packages/research-workbench-core/src/comparisonEngine";
import { designFields } from "../../../../../packages/research-workbench-core/src/handoff";
import { tr } from "./translations";
import { DataView } from "./DataView";

it("translates all condition and design labels", () => {
  using _locale = researchLocaleScope("en");
  for (const label of [...Object.values(labels), ...Object.values(designFields)])
    expect(tr(label)).not.toMatch(/[가-힣]/u);
});
it("draws a normalized image selection backwards and clamps drags to the image", async () => {
  using _locale = researchLocaleScope("ko");
  const select = vi.fn();
  const noop = () => {};
  await using screen = await render(
    <DataView
      data={{
        text: "",
        url: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='100'/%3E",
      }}
      file={{ kind: "image", name: "plot.png", sha: "0", encoding: "", mime: "image/png", size: 5 }}
      select={select}
      hidden={[]}
      hide={noop}
      filter=""
      setFilter={noop}
      selected={null}
    />,
  );
  const image = screen.getByRole("img").element() as HTMLImageElement;
  await image.decode();
  const el = image.parentElement!;
  const box = el.getBoundingClientRect();
  const send = (type: string, x: number, y: number) =>
    act(() => {
      el.dispatchEvent(
        new PointerEvent(type, {
          pointerId: 7,
          isPrimary: true,
          bubbles: true,
          clientX: box.x + box.width * x,
          clientY: box.y + box.height * y,
        }),
      );
    });
  await send("pointerdown", 0.75, 0.8);
  await send("pointermove", -1, 0.2);
  await send("pointerup", -1, 0.2);
  expect(getComputedStyle(el.querySelector("i")!).position).toBe("absolute");
  await screen.getByRole("button", { name: "영역 선택" }).click();
  expect(select.mock.calls[0]?.[0].locator).toMatchObject({
    x: 0,
    y: 0.2,
    w: 0.75,
    h: expect.closeTo(0.6),
  });
});

it("shows only the current stage in the review bar and jumps to it", async () => {
  using _locale = researchLocaleScope("en");
  const { ResearchLoopBar } = await import("../loop/ResearchLoopBar");
  const onJump = vi.fn();
  await using screen = await render(
    <div style={{ width: 184 }}>
      <ResearchLoopBar
        compact
        title="Stages"
        jumpLabel="Custom-analysis-with-an-extended-name"
        onJump={onJump}
        orbit={{
          orbitState: "needs_intervention",
          roundLabel: "R1",
          activeNodeId: "b",
          nodes: [
            { id: "a", bind: "design", label: "Inspect input", status: "done", sublabel: null },
            {
              id: "b",
              bind: "custom",
              label: "Custom-analysis-with-an-extended-name",
              status: "attention",
              sublabel: null,
            },
            { id: "c", bind: "review", label: "Write", status: "pending", sublabel: null },
          ],
        }}
      />
    </div>,
  );
  expect(screen.container.querySelector("ol")).toBeNull();
  const nav = screen.getByRole("navigation", { name: "Stages" }).element();
  expect(nav.scrollWidth).toBeLessThanOrEqual(nav.clientWidth);
  await screen.getByRole("button", { name: /Custom-analysis/ }).click();
  expect(onJump).toHaveBeenCalledOnce();
});

it("triages chats attention-first, moves with arrow keys and opens the selected one on Enter", async () => {
  using _locale = researchLocaleScope("ko");
  const { OrbitDeck } = await import("./OrbitDeck");
  const waiting = vi.fn();
  const working = vi.fn();
  await using screen = await render(
    <OrbitDeck
      go={vi.fn()}
      orbits={[]}
      extras={[
        {
          id: "2",
          attention: false,
          running: true,
          title: "검색 결과 정리",
          status: "AI 작업 중",
          open: working,
        },
        {
          id: "1",
          attention: true,
          running: false,
          title: "분류 기준 선택",
          status: "답변 대기",
          open: waiting,
        },
      ]}
    />,
  );
  const urgent = screen.getByRole("group", { name: "지금 개입 필요" });
  const first = urgent.getByRole("option", { name: "분류 기준 선택" });
  await expect.element(first).toHaveAttribute("aria-selected", "true");
  expect(first.element().textContent).toContain("대화 · 답변 대기");
  const second = screen.getByRole("option", { name: "검색 결과 정리" });
  (first.element() as HTMLElement).focus();
  await act(async () => {
    first
      .element()
      .dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  });
  await expect.element(second).toHaveAttribute("aria-selected", "true");
  await act(async () => {
    second.element().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  expect(working).toHaveBeenCalledOnce();
  expect(waiting).not.toHaveBeenCalled();
  await screen.getByRole("button", { name: /실행 중/ }).click();
  await expect.element(first).not.toBeInTheDocument();
  await expect.element(screen.getByRole("option", { name: "검색 결과 정리" })).toBeVisible();
});

it("opens a row directly when the window is too narrow for the preview pane", async () => {
  using _locale = researchLocaleScope("ko");
  using _narrow = vi
    .spyOn(window, "matchMedia")
    .mockReturnValue({ matches: false } as MediaQueryList);
  const { OrbitDeck } = await import("./OrbitDeck");
  const open = vi.fn();
  await using screen = await render(
    <OrbitDeck
      go={vi.fn()}
      orbits={[]}
      extras={[
        {
          id: "1",
          attention: true,
          running: false,
          title: "분류 기준 선택",
          status: "답변 대기",
          open,
        },
      ]}
    />,
  );
  await screen.getByRole("option", { name: "분류 기준 선택" }).click();
  expect(open).toHaveBeenCalledOnce();
});

it("computes automatic version diffs without manual row ID column inputs", async () => {
  using _locale = researchLocaleScope("ko");
  const { page } = await import("vite-plus/test/browser");
  const { buildVersionDiff, VersionDiffDialog } = await import("./VersionDiff");
  const old = {
    id: "v1",
    seq: 1,
    hash: "a",
    created: "",
    parent: null,
    files: [
      {
        name: "metrics.csv",
        sha: "1",
        size: 10,
        kind: "csv" as const,
        encoding: "utf-8",
        mime: "text/csv",
      },
    ],
  };
  const next = {
    id: "v2",
    seq: 2,
    hash: "b",
    created: "",
    parent: "v1",
    changed: ["c1"],
    files: [
      {
        name: "metrics.csv",
        sha: "2",
        size: 10,
        kind: "csv" as const,
        encoding: "utf-8",
        mime: "text/csv",
      },
    ],
  };
  const docs: Record<string, string[][]> = {
    v1: [
      ["model", "latency"],
      ["A", "207.95"],
    ],
    v2: [
      ["model", "latency"],
      ["A", "190.21"],
    ],
  };
  const state = {
    claims: [{ id: "c1", text: "응답 시간이 줄었다." }],
  } as unknown as import("../../../../../packages/research-workbench-core/src/model").Workspace;
  const result = await buildVersionDiff(old, next, state, async (version) => ({
    text: "",
    rows: docs[version] ?? [],
  }));
  const selectClaim = vi.fn();
  await using _screen = await render(
    <VersionDiffDialog
      diff={result}
      loading={false}
      dismiss={vi.fn()}
      onSelectClaim={selectClaim}
      bases={[old]}
      onBase={vi.fn()}
    />,
  );
  const dialog = page.getByRole("dialog");
  await expect.element(dialog).toBeVisible();
  expect(dialog.element().textContent).not.toContain("행 식별 열 번호");
  await expect.element(dialog.getByText("207.95")).toBeVisible();
  await expect.element(dialog.getByText("190.21")).toBeVisible();
  await dialog.getByRole("button", { name: "응답 시간이 줄었다." }).click();
  expect(selectClaim).toHaveBeenCalledWith("c1");
});

it("retains offline comparisons, questions and plans and records a verdict only when chosen", async () => {
  using _locale = researchLocaleScope("en");
  const { Inspector } = await import("./Inspector");
  const { page, userEvent } = await import("vite-plus/test/browser");
  const claim = { id: "trial", version: "v", text: "Trial", kind: "observation" };
  const write = vi.fn();
  const panel = {
    state: {
      project: { id: "flow" },
      claims: [claim],
      questions: [],
      comparisons: [],
      replies: [],
      checkpoints: [],
      plans: [],
      decisions: [],
      evidence: [
        {
          id: "e",
          claim: "trial",
          role: "support",
          file: "a.csv",
          locator: { kind: "csv_cell", record: 2 },
          excerpt: "20",
        },
      ],
    },
    version: { id: "v", files: [{ kind: "csv", name: "a.csv" }] },
    claim,
    requested: null,
    resume: { draft: "Trial" },
    source: null,
    write,
    run: async () => ({
      rows: [
        ["model", "time"],
        ["A", "20"],
        ["B", "19"],
      ],
    }),
  } as unknown as import("./Inspector").Panel;
  vi.stubGlobal("reviewBridge", { offline: true });
  try {
    await using screen = await render(<Inspector {...panel} />);
    const press = (name: string) => screen.getByRole("button", { name, exact: true }).click();
    expect(screen.getByRole("tab").all()).toHaveLength(0);
    expect(screen.getByRole("textbox").all()).toHaveLength(0);
    expect(screen.getByRole("combobox").all()).toHaveLength(0);
    expect(screen.container.textContent).not.toMatch(/AI review|[가-힣]/u);
    await press("Add comparison");
    const dialog = page.getByRole("dialog");
    expect(dialog.getByRole("combobox").all()).toHaveLength(2);
    await dialog.getByRole("button", { name: "Comparison details" }).click();
    await expect
      .element(dialog.getByRole("combobox", { name: "Variable to change" }))
      .toBeVisible();
    await userEvent.keyboard("{Escape}");
    expect(write).not.toHaveBeenCalled();
    await press("Decide");
    await dialog.getByRole("button", { name: "Reject", exact: true }).click();
    const save = dialog.getByRole("button", { name: "Save judgment" });
    await expect.element(save).toBeDisabled();
    await dialog.getByRole("textbox", { name: "Reason for rejection" }).fill("Noise only");
    await save.click();
    expect(write).toHaveBeenCalledWith(
      "claims.decide",
      { status: "rejected", reason: "Noise only", scope: "" },
      expect.any(Function),
    );
    await userEvent.keyboard("{Escape}");
    write.mockClear();
    await press("Plan next experiment");
    await expect.element(page.getByRole("dialog", { name: "Plan next experiment" })).toBeVisible();
    expect(dialog.getByRole("textbox").all()).toHaveLength(1);
    await expect.element(dialog.getByRole("textbox")).toHaveValue("Trial");
    expect(dialog.element().textContent).not.toMatch(/[가-힣]/u);
    await dialog.getByRole("button", { name: "Confirm plan" }).click();
    expect(write).toHaveBeenCalledWith(
      "plans.save",
      expect.objectContaining({
        status: "ready",
        newQuestion: "Trial",
        design: expect.objectContaining({ return: "a.csv", baseline: "Current baseline" }),
      }),
      expect.any(Function),
    );
    await userEvent.keyboard("{Escape}");
    await press("Notes · questions");
    await expect.element(page.getByRole("dialog", { name: "Notes · questions" })).toBeVisible();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("summarizes a matching pair and surfaces a later mismatch instead of claiming an improvement", async () => {
  using _locale = researchLocaleScope("en");
  const { ComparisonSummary } = await import("./CompareStep");
  const { compare } =
    await import("../../../../../packages/research-workbench-core/src/comparisonEngine");
  const base = {
    value: 20,
    unit: "ms",
    direction: "lower" as const,
    conditions: { dataset: "test", model: "A", stat: "mean", scope: "total", repetition: "run" },
  };
  const next = { ...base, value: 19 };
  const other = { ...next, conditions: { ...next.conditions, scope: "partial" } };
  const comparison = (candidates: (typeof base)[]) => ({
    metrics: [base, ...candidates],
    results: compare("general", base, candidates, []),
  });
  await using screen = await render(<ComparisonSummary comparison={comparison([next])} />);
  await expect
    .element(screen.getByText("Conditions match · Improvement +5.0% (20.0 → 19.0 ms)"))
    .toBeVisible();
  await screen.rerender(<ComparisonSummary comparison={comparison([next, other])} />);
  await expect.element(screen.getByText(/Conditions differ/)).toBeVisible();
  expect(screen.container.textContent).not.toMatch(/Improvement|[가-힣]/u);
});
