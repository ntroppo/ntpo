import { captureBoard } from "../shell/researchBoard.testkit";
import "~/index.css";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import { researchLocaleScope } from "../harness.testkit";
import { compare } from "../../../../../packages/research-workbench-core/src/comparisonEngine";
import { sampleStudy } from "../../../../../packages/research-workbench-core/src/sampleStudy";
import { csvRows, span } from "../../../../../packages/research-workbench-core/src/locators";
import { summarizeTable } from "../../../../../packages/research-workbench-core/src/tableBrief";
import type { Workspace } from "../../../../../packages/research-workbench-core/src/model";
import { Reader, type Props } from "./Reader";
import { ReviewWorkbench } from "./App";
import { publishReviews } from "./directory";
import { reviewOrbit } from "../../../../../packages/research-workbench-core/src/loop";
import type { Input } from "./client";

function report(withClaim = false, destination: Props["destination"] = null, revised = false) {
  const sample = sampleStudy(2);
  const rows = [...csvRows(sample.csv)];
  const created = "2026-12-15";
  const quote = sample.text.split("\n").at(-1)!;
  const source = {
    file: "report.md",
    locator: span(sample.text, sample.text.indexOf(quote), sample.text.length),
  };
  const state: Workspace = {
    project: {
      id: "test-reader",
      name: sample.title,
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
        id: "v1",
        seq: 1,
        hash: "hash",
        created,
        parent: null,
        files: [
          {
            name: "report.md",
            kind: "markdown",
            sha: "md",
            encoding: "utf-8",
            size: 100,
            mime: "text/markdown",
          },
          {
            name: "timings.csv",
            kind: "csv",
            sha: "csv",
            encoding: "utf-8",
            size: 200,
            mime: "text/csv",
          },
        ],
      },
    ],
    resume: null,
    claims: withClaim
      ? [
          {
            id: "c1",
            version: "v1",
            parent: "",
            kind: "comparison",
            quote,
            text: "처리 시간 비교",
            source,
          },
        ]
      : [],
    decisions: [],
    evidence: [],
    comparisons: [],
    plans: [],
    checkpoints: [],
    exports: [],
    results: [],
    handoffs: [],
    replies: [],
    questions: [],
  };
  if (revised) {
    const original = state.versions[0]!;
    state.versions.push({
      ...original,
      seq: 2,
      id: "v2",
      parent: original.id,
      hash: "revised",
      changed: ["c1"],
      files: original.files.map((file) =>
        file.kind === "csv" ? { ...file, sha: "revised" } : file,
      ),
    });
  }
  const save = vi.fn();
  const props: Props = {
    state,
    destination,
    orbit: undefined,
    flush: { current: null },
    warn: vi.fn(),
    notify: vi.fn(),
    onNew: vi.fn(),
    task: async (work) => {
      await work();
    },
    refresh: async () => {},
    run: async <T,>(method: string, input?: Input) => {
      switch (method) {
        case "document":
          if (revised && input?.version === "v1" && input.file === "timings.csv") {
            const text = sampleStudy(1).csv;
            return { text, rows: [...csvRows(text)] } as T;
          }
          return (
            input?.file === "report.md" ? { text: sample.text } : { text: sample.csv, rows }
          ) as T;
        case "report.view":
        case "sync.profile":
          return null as T;
        case "table.brief":
          return summarizeTable(rows) as T;
        case "comparisons.check":
        case "claims.link":
        case "projects.ackDiff":
        case "projects.saveResume":
        case "report.export":
          save(method, input);
          return undefined as T;
        default:
          throw Error(method);
      }
    },
  };
  return {
    element: (
      <div className="flex h-[90vh] flex-col" style={{ width: "90vw" }}>
        <Reader {...props} />
      </div>
    ),
    quote,
    source,
    save,
    props,
  };
}

async function selectSentence(element: Element) {
  const paper = element.closest<HTMLElement>("[data-review=paper]")!;
  const bounds = paper.getBoundingClientRect();
  const range = document.createRange();
  const text = element.textContent!.trimEnd();
  range.setStart(element.firstChild!, 0);
  range.setEnd(element.firstChild!, text.length);
  const lines = range.getClientRects();
  const first = lines[0]!,
    last = lines[lines.length - 1]!;
  await userEvent.dragAndDrop(paper, paper, {
    sourcePosition: {
      x: first.left - bounds.left + 1,
      y: first.top - bounds.top + first.height / 2,
    },
    targetPosition: {
      x: last.right - bounds.left - 0.9,
      y: last.top - bounds.top + last.height / 2,
    },
  });
  expect(window.getSelection()?.toString()).toBe(text);
}

it("leaves native copy and the context menu available without a claim editor on unlinked reports", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(360, 780);
  const { element, save, props } = report();
  await using screen = await render(element);
  const sentence = screen.getByText("R2가 R1보다 전체 처리 시간이 짧다.", { exact: true });
  await expect.element(sentence).toBeVisible();
  await selectSentence(sentence.element());
  expect(screen.getByRole("group", { name: "선택한 부분" }).query()).toBeNull();
  const copy = vi.fn((event: ClipboardEvent) => event.preventDefault());
  document.addEventListener("copy", copy);
  try {
    await userEvent.keyboard("{ControlOrMeta>}c{/ControlOrMeta}");
    expect(copy).toHaveBeenCalledOnce();
  } finally {
    document.removeEventListener("copy", copy);
  }
  const menu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 });
  expect(sentence.element().dispatchEvent(menu)).toBe(true);
  await userEvent.keyboard("{Shift>}{F10}{/Shift}");
  expect(screen.getByRole("textbox", { name: "검토 문장" }).query()).toBeNull();
  await screen.getByRole("button", { name: /^원본 표/u }).click();
  await expect.element(screen.getByRole("textbox", { name: "행 필터" })).toBeVisible();
  expect(screen.container.querySelector("[data-review=paper]")).not.toBeNull();
  await screen.getByRole("button", { name: "검토 메뉴" }).click();
  await expect.element(page.getByRole("menuitem", { name: "검색" })).toBeVisible();
  expect(page.getByRole("menuitem", { name: "검토", exact: true }).query()).toBeNull();
  await act(async () => {
    await props.flush.current!();
  });
  expect(save.mock.calls.every(([, input]) => !input.selection && !input.draft)).toBe(true);
});

it.each([360, 1010])(
  "opens a saved claim on request and keeps its revision draft across review toggles at %i px",
  async (width) => {
    using _locale = researchLocaleScope("ko");
    await page.viewport(width, 780);
    const { element, save, props } = report(true);
    await using screen = await render(element);
    const button = (name: string) => screen.getByRole("button", { name, exact: true });
    await expect.element(screen.getByRole("heading", { name: "표 분석" })).toBeVisible();
    expect(button("검토 닫기").query()).toBeNull();
    await button("검토 메뉴").click();
    await page.getByRole("menuitem", { name: "검토", exact: true }).click();
    await captureBoard("reading-tools-" + width);
    await button("주장 수정").click();
    const input = screen.getByRole("textbox", { name: "검토 문장" });
    await expect.element(input).toHaveValue("처리 시간 비교");
    await input.fill("측정 조건이 같은지 확인");
    await expect.element(button("수정본 등록")).toBeEnabled();
    await userEvent.keyboard("{Escape}");
    await expect.element(button("검토 메뉴")).toHaveFocus();
    await button("검토 메뉴").click();
    await page.getByRole("menuitem", { name: "검토", exact: true }).click();
    await expect.element(input).toHaveValue("측정 조건이 같은지 확인");
    await button("검토 닫기").click();
    await expect.element(button("검토 메뉴")).toHaveFocus();
    await act(async () => {
      await props.flush.current!();
    });
    expect(save).toHaveBeenCalledWith(
      "projects.saveResume",
      expect.objectContaining({ claim: "c1", draft: "측정 조건이 같은지 확인" }),
    );
  },
);

it("opens an existing claim, returns to reading and explicitly links the selected evidence", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(1010, 780);
  const { element, quote, source, save } = report(true);
  await using screen = await render(element);
  await expect.element(screen.getByRole("heading", { name: "표 분석" })).toBeVisible();
  expect(screen.getByText(/미검토/).query()).toBeNull();
  await screen.getByRole("button", { name: "검토 메뉴" }).click();
  await page.getByRole("menuitem", { name: "검토", exact: true }).click();
  await expect.element(screen.getByRole("button", { name: "다음 실험 계획" })).toBeVisible();
  expect(screen.getByRole("button", { name: "검토 시작" }).query()).toBeNull();
  await userEvent.keyboard("{Alt>}{ArrowLeft}{/Alt}");
  const sentence = screen.getByText(quote, { exact: true });
  await selectSentence(sentence.element());
  expect(screen.getByRole("button", { name: "검토 닫기", exact: true }).query()).toBeNull();
  await expect
    .element(screen.getByRole("button", { name: "다음 실험 계획" }))
    .not.toBeInTheDocument();
  await screen.getByRole("button", { name: "근거 연결", exact: true }).click();
  const add = screen.getByRole("button", { name: "선택한 위치 근거로 추가" });
  await expect.element(add).toBeVisible();
  expect(save.mock.calls.some(([method]) => method === "claims.link")).toBe(false);
  await add.click();
  await vi.waitFor(() =>
    expect(save).toHaveBeenCalledWith("claims.link", {
      version: "v1",
      claim: "c1",
      role: "support",
      source,
    }),
  );
});

it.each(["compare", "decisions", "replies", "read"] as const)(
  "opens the review destination for a %s link",
  async (panel) => {
    using _locale = researchLocaleScope("ko");
    await page.viewport(390, 780);
    const { element } = report(true, { panel, claimId: "c1", versionId: "v1" });
    await using screen = await render(element);
    if (panel === "read")
      await expect.element(screen.getByRole("button", { name: "다음 실험 계획" })).toBeVisible();
    else if (panel === "decisions")
      await expect.element(screen.getByRole("button", { name: "검토 닫기" })).toBeVisible();
    else
      await expect
        .element(
          page.getByRole("dialog", {
            name: panel === "replies" ? "메모 · 질문" : "조건 비교 추가",
          }),
        )
        .toBeVisible();
  },
);

it.each([360, 1010])(
  "aligns units with values and exports the original Markdown at %i px",
  async (width) => {
    using _locale = researchLocaleScope("ko");
    await page.viewport(width, 780);
    const { element, save } = report();
    await using screen = await render(element);
    await expect.element(screen.getByRole("heading", { name: "표 분석" })).toBeVisible();
    const unit = screen.getByText("ms", { exact: true }).element().getBoundingClientRect();
    const bars = page.elementLocator(screen.container.querySelector("[data-review=bars]")!);
    for (const value of ["12", "9", "20", "19"]) {
      const cell = bars.getByText(value, { exact: true }).element();
      expect(cell.getBoundingClientRect().right).toBeCloseTo(unit.right, 0);
      expect(getComputedStyle(cell).fontVariantNumeric).toContain("tabular-nums");
    }
    await screen.getByRole("button", { name: "검토 메뉴" }).click();
    await page.getByRole("menuitem", { name: "보고서 저장 (Markdown)" }).click();
    expect(save).toHaveBeenCalledWith("report.export", {
      text: [
        sampleStudy(2).text,
        "## 표 분석",
        "### timings.csv",
        "\ntime ms",
        "- R1 · 12\n- R2 · 9\n- R3 · 20\n- R4 · 19",
        "\n|  | time |\n| --- | --- |\n| R1 | 12 |\n| R2 | 9 |\n| R3 | 20 |\n| R4 | 19 |",
      ].join("\n\n"),
    });
  },
);

function workbench(props: Props) {
  const { project, versions } = props.state;
  const version = versions.at(-1)!;
  const orbit = reviewOrbit(project, {
    versionId: version.id,
    seq: version.seq,
    checkpointId: "",
    claimCount: props.state.claims.length,
    evidenceCount: 0,
    comparisonCount: 0,
    issues: [],
  });
  vi.stubGlobal("reviewBridge", {
    offline: true,
    onClose: () => () => {},
    call: async ({ method, input }: { method: string; input: Input }) => {
      let data: unknown;
      if (method === "projects.home") data = [{ project, orbit, review: 0, reasons: [], bytes: 0 }];
      else if (method === "loops.snapshot") data = [];
      else if (method === "projects.resume") data = props.state;
      else data = await props.run(method, input);
      return { ok: true, revision: 1, data };
    },
  });
  return {
    element: (
      <div className="h-dvh">
        <ReviewWorkbench
          entry={{ projectId: project.id, intent: undefined, target: undefined }}
          registerFlush={props.flush}
        />
      </div>
    ),
    [Symbol.dispose]() {
      vi.unstubAllGlobals();
      publishReviews([]);
    },
  };
}

it("omits the comparison menu item when the selected version has no predecessor", async () => {
  using _locale = researchLocaleScope("ko");
  using app = workbench(report().props);
  await using screen = await render(app.element);
  await expect.element(screen.getByRole("heading", { name: "표 분석" })).toBeVisible();
  expect(screen.getByRole("button", { name: "다음 버전 열기" }).query()).toBeNull();
  await screen.getByRole("button", { name: "검토 메뉴" }).click();
  await expect.element(page.getByRole("menuitem", { name: "다음 버전 열기" })).toBeVisible();
  await expect.element(page.getByRole("menuitem", { name: "프로젝트 설정" })).toBeVisible();
  expect(page.getByRole("menuitem", { name: "변경점 비교" }).query()).toBeNull();
});

it.each(["keyboard", "pointer", "link"] as const)(
  "opens the version comparison via %s and acknowledges the changed version",
  async (method) => {
    const english = method === "pointer";
    using _locale = researchLocaleScope(english ? "en" : "ko");
    await page.viewport(english ? 1010 : 360, 780);
    const { element, save, props } = report(
      true,
      method === "link" ? { panel: "diff", versionId: "v2" } : null,
      true,
    );
    using app = method === "link" ? null : workbench(props);
    await using screen = await render(app?.element ?? element);
    const compare = english ? "Compare changes" : "변경점 비교";
    const more = screen.getByRole("button", {
      name: english ? "Review menu" : "검토 메뉴",
    });
    expect(screen.getByRole("button", { name: compare }).query()).toBeNull();
    if (method !== "link") {
      await expect
        .element(screen.getByRole("heading", { name: english ? "Table analysis" : "표 분석" }))
        .toBeVisible();
      const item = page.getByRole("menuitem", { name: compare });
      if (method === "keyboard") {
        more.element().focus();
        await userEvent.keyboard("{ArrowDown}");
        await expect
          .element(page.getByRole("menuitem", { name: english ? "View sources" : "자료 보기" }))
          .toHaveFocus();
        await userEvent.keyboard("{ArrowDown}");
        await expect
          .element(page.getByRole("menuitem", { name: english ? "Search" : "검색" }))
          .toHaveFocus();
        await userEvent.keyboard("{ArrowDown}{ArrowDown}");
        await expect.element(item).toHaveFocus();
        await userEvent.keyboard("{Enter}");
      } else {
        await more.click();
        await item.click();
      }
    }
    const dialog = page.getByRole("dialog");
    await expect.element(dialog.getByText("22.0", { exact: true })).toBeVisible();
    await expect.element(dialog.getByText("19.0", { exact: true })).toBeVisible();
    expect(save).toHaveBeenCalledWith("projects.ackDiff", { version: "v2" });
    await userEvent.keyboard("{Escape}");
    await expect.element(dialog).not.toBeInTheDocument();
    if (method === "keyboard") await expect.element(more).toHaveFocus();
    if (method === "pointer") {
      await more.click();
      await page.getByRole("menuitem", { name: "Version 2" }).click();
      await expect
        .element(page.getByRole("menuitemradio", { name: "Version 2 · 12/15 · latest" }))
        .toHaveAttribute("aria-checked", "true");
      await page.getByRole("menuitemradio", { name: "Version 1 · 12/15" }).click();
      await expect.element(screen.getByText("Version 1")).toBeVisible();
      await more.click();
      await expect.element(page.getByRole("menuitem", { name: "Project settings" })).toBeVisible();
      expect(page.getByRole("menuitem", { name: compare }).query()).toBeNull();
      await act(async () => {
        expect(await props.flush.current?.()).toBe(true);
      });
      expect(save).toHaveBeenCalledWith(
        "projects.saveResume",
        expect.objectContaining({ version: "v1" }),
      );
    }
  },
);

it.each(["ko", "en"] as const)(
  "copies only the selected Markdown as a proposed experiment request in %s",
  async (locale) => {
    using _locale = researchLocaleScope(locale);
    const ko = locale === "ko";
    await page.viewport(ko ? 320 : 1010, 780);
    const { props, save, quote } = report(false, null, true);
    const previous = props.run;
    const copy = vi.fn();
    props.run = async <T,>(method: string, input?: Input) => {
      if (method === "draft.copy") {
        copy(input);
        return true as T;
      }
      return previous<T>(method, input);
    };
    using app = workbench(props);
    await using screen = await render(app.element);
    const sentence = screen.getByText(quote, { exact: true });
    const more = screen.getByRole("button", { name: ko ? "검토 메뉴" : "Review menu" });
    const request = page.getByRole("menuitem", {
      name: ko ? "다음 실험 요청 복사" : "Copy next experiment request",
    });
    await expect.element(sentence).toBeVisible();
    expect(screen.container.querySelector("main [data-review=bar]")).toBeNull();
    expect(
      screen.container.querySelector("[data-workspace-page-header] [data-review=bar]"),
    ).not.toBeNull();
    await more.click();
    await expect
      .element(page.getByRole("menuitem", { name: ko ? "검색" : "Search" }))
      .toBeVisible();
    expect(request.query()).toBeNull();
    await userEvent.keyboard("{Escape}");
    await selectSentence(sentence.element());
    if (ko) await more.click();
    else {
      more.element().focus();
      await userEvent.keyboard("{ArrowDown}");
    }
    await expect.element(request).toBeVisible();
    expect(copy).not.toHaveBeenCalled();
    if (ko) await request.click();
    else {
      await expect.element(request).toHaveFocus();
      await userEvent.keyboard("{Enter}");
    }
    const receipt = screen.getByText(ko ? "클립보드에 복사했어요." : "Copied to clipboard.");
    await expect.element(receipt).toBeVisible();
    expect(copy).toHaveBeenCalledOnce();
    const text = copy.mock.calls[0]?.[0].text;
    expect(text).toContain(quote);
    expect(text).not.toMatch(/report\.md|timings\.csv|R2가 R1보다|test-reader|속도 비교 검토/u);
    expect(text).toContain(ko ? "2~3개" : "2 or 3");
    expect(text).toContain(ko ? "승인" : "approv");
    expect(text).toContain(ko ? "지시" : "instructions");
    expect(save).not.toHaveBeenCalled();
    if (ko) await expect.element(receipt).not.toBeInTheDocument();
    else {
      await more.click();
      await page.getByRole("menuitem", { name: "Save report (Markdown)" }).click();
      await expect.element(screen.getByText("Saved the combined report.")).toBeVisible();
      expect(receipt.query()).toBeNull();
    }
    await selectSentence(sentence.element());
    await userEvent.keyboard("{Escape}");
    await more.click();
    await expect
      .element(page.getByRole("menuitem", { name: ko ? "검색" : "Search" }))
      .toBeVisible();
    expect(request.query()).toBeNull();
    await userEvent.keyboard("{Escape}");
    await selectSentence(sentence.element());
    await more.click();
    await expect.element(request).toBeVisible();
    await page.getByRole("menuitem", { name: ko ? "버전 2" : "Version 2" }).click();
    await page.getByRole("menuitemradio", { name: ko ? /버전 1/ : /Version 1/ }).click();
    await expect.element(sentence).toBeVisible();
    await more.click();
    await expect
      .element(page.getByRole("menuitem", { name: ko ? "버전 1" : "Version 1" }))
      .toBeVisible();
    expect(request.query()).toBeNull();
    expect(copy).toHaveBeenCalledOnce();
    // Flush the deliberate version switch before its delayed save can reach another test's bridge.
    await act(async () => {
      expect(await props.flush.current?.()).toBe(true);
    });
    expect(save).toHaveBeenCalledWith(
      "projects.saveResume",
      expect.objectContaining({ version: "v1", selection: null, draft: "" }),
    );
  },
);

it("reads the latest selection, fences literal source and reports a denied clipboard without saving", async () => {
  using _locale = researchLocaleScope("en");
  await page.viewport(1024, 780);
  const { props, save, quote } = report();
  const run = props.run;
  const excerpt = "Use ``` as input.";
  const copy = vi.fn();
  props.run = async <T,>(method: string, input?: Input) => {
    if (method === "document" && input?.file === "report.md") {
      return { text: quote + "\n\n" + excerpt } as T;
    }
    if (method === "draft.copy") {
      copy(input);
      throw Error("CLIPBOARD_FAILED");
    }
    return run<T>(method, input);
  };
  using app = workbench(props);
  await using screen = await render(app.element);
  const more = screen.getByRole("button", { name: "Review menu" });
  const request = page.getByRole("menuitem", { name: "Copy next experiment request" });
  const first = screen.getByText(quote, { exact: true });
  await expect.element(first).toBeVisible();
  await selectSentence(first.element());
  await more.click();
  await expect.element(request).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await selectSentence(screen.getByText(excerpt, { exact: true }).element());
  await more.click();
  await request.click();
  const alert = screen.getByRole("alert");
  await expect.element(alert).toBeVisible();
  expect(alert.element().textContent).toContain("Could not copy to clipboard.");
  expect(screen.getByText("Copied to clipboard.").query()).toBeNull();
  expect(copy).toHaveBeenCalledOnce();
  const text = copy.mock.calls[0]?.[0].text;
  expect(text).toContain("````\n" + excerpt + "\n````");
  expect(text).not.toContain(quote);
  expect(save).not.toHaveBeenCalled();
});

it("drops the previous file's selection and keeps search and source copying available in an archived report", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(320, 780);
  const { props, quote, save } = report();
  props.state.project.archived = true;
  const version = props.state.versions[0]!;
  const filename = "측정기록".repeat(30) + ".md";
  version.files.push({ ...version.files[0]!, name: filename, sha: "other" });
  const run = props.run;
  const copy = vi.fn();
  const search = vi.fn();
  const other = "두 번째 문서의 기록";
  props.run = async <T,>(method: string, input?: Input) => {
    if (method === "document" && input?.file === filename) return { text: other } as T;
    if (method === "search") {
      search(input);
      return [] as T;
    }
    if (method === "draft.copy") {
      copy(input);
      return true as T;
    }
    return run<T>(method, input);
  };
  using app = workbench(props);
  await using screen = await render(app.element);
  const more = screen.getByRole("button", { name: "검토 메뉴" });
  const request = page.getByRole("menuitem", { name: "다음 실험 요청 복사" });
  const first = screen.getByText(quote, { exact: true });
  await expect.element(first).toBeVisible();
  await selectSentence(first.element());
  await more.click();
  await expect.element(request).toBeVisible();
  expect(page.getByRole("menuitem", { name: "다음 버전 열기" }).query()).toBeNull();
  await page.getByRole("menuitem", { name: "자료 보기" }).click();
  const next = page.getByRole("menuitem", { name: filename });
  await expect.element(next).toBeVisible();
  expect(next.element().scrollWidth).toBeLessThanOrEqual(next.element().clientWidth + 1);
  await next.click();
  const second = screen.getByText(other, { exact: true });
  await expect.element(second).toBeVisible();
  await more.click();
  await expect.element(page.getByRole("menuitem", { name: "검색" })).toBeVisible();
  expect(request.query()).toBeNull();
  await userEvent.keyboard("{Escape}");
  await userEvent.keyboard("{ControlOrMeta>}k{/ControlOrMeta}");
  const dialog = page.getByRole("dialog", { name: "검색" });
  await dialog.getByRole("textbox").fill("기록");
  await dialog.getByRole("button", { name: "찾기" }).click();
  await vi.waitFor(() =>
    expect(search).toHaveBeenCalledWith({ query: "기록", archived: true, history: false }),
  );
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  await more.click();
  await page.getByRole("menuitem", { name: "자료 보기" }).click();
  await page.getByRole("menuitem", { name: "원문 보기" }).click();
  const paper = screen.container.querySelector("[data-review=paper]")!;
  await selectSentence(paper);
  await more.click();
  await request.click();
  expect(copy).toHaveBeenCalledOnce();
  expect(copy.mock.calls[0]?.[0].text).toContain(other);
  expect(copy.mock.calls[0]?.[0].text).not.toContain(filename);
  expect(copy.mock.calls[0]?.[0].text).not.toContain(quote);
  expect(save).not.toHaveBeenCalled();
});

function savedComparison(first: number, second: number, archived = false) {
  const app = report(true, {
    panel: "compare",
    versionId: "v1",
    claimId: "c1",
    comparisonId: "pair",
  });
  const { state } = app.props;
  const rows = [...csvRows(sampleStudy(2).csv)];
  state.versions[0]!.files[1]!.columns = rows[0]!;
  state.project.archived = archived;
  const source = (record: number) => ({
    file: "timings.csv",
    record,
    column: 2,
    unit: "ms",
    direction: "lower" as const,
    conditions: {},
  });
  const metrics = [first, second].map((record) => {
    const row = rows[record - 1]!;
    return {
      value: Number(row[1]),
      unit: "ms",
      direction: "lower" as const,
      conditions: Object.fromEntries(rows[0]!.map((name, i) => [name, row[i]!])),
    };
  });
  state.comparisons = [
    {
      id: "pair",
      version: "v1",
      claim: "c1",
      question: "latency",
      base: source(first),
      candidates: [source(second)],
      vary: ["model"],
      metrics,
      results: compare("latency", metrics[0]!, [metrics[1]!], ["model"]),
    },
  ];
  return app;
}

it.each([360, 1010])(
  "shows only the saved result until editing, and cancels without writing at %i px",
  async (width) => {
    using _locale = researchLocaleScope("ko");
    await page.viewport(width, 720);
    const { element, save } = savedComparison(4, 5);
    await using _screen = await render(element);
    const dialog = page.getByRole("dialog");
    const button = (name: string) => dialog.getByRole("button", { name, exact: true });
    const select = (name: string) => dialog.getByRole("combobox", { name, exact: true });
    await expect.element(dialog.getByText("비교 가능")).toBeVisible();
    await expect.element(dialog.getByText("개선율 +5.0%")).toBeVisible();
    await expect.element(dialog.getByText("20 → 19 ms")).toBeVisible();
    expect(dialog.getByRole("table").query()).toBeNull();
    expect(dialog.getByRole("combobox").all()).toHaveLength(0);
    expect(dialog.element().scrollWidth).toBeLessThanOrEqual(dialog.element().clientWidth + 1);
    // Wait for the dialog to move focus into the fieldset before sending keyboard input.
    await expect.element(dialog.getByRole("group")).toHaveFocus();
    button("조건 변경").element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(select("기준")).toHaveFocus();
    await expect.element(select("기준")).toHaveTextContent("R3");
    await expect.element(select("후보")).toHaveTextContent("R4");
    expect(dialog.element().textContent).not.toMatch(/비교 가능|개선율/u);
    await select("기준").click();
    await page.getByRole("option", { name: "R1" }).click();
    await button("취소").click();
    await expect.element(button("조건 변경")).toHaveFocus();
    await expect.element(dialog.getByText("개선율 +5.0%")).toBeVisible();
    expect(save).not.toHaveBeenCalledWith("comparisons.check", expect.anything());
    await button("조건 변경").click();
    await expect.element(select("기준")).toHaveTextContent("R3");
    await button("비교 조건 세부 설정").click();
    await expect.element(dialog.getByRole("textbox", { name: "단위" })).toHaveValue("ms");
    await expect.element(select("비교 표")).toHaveTextContent("timings.csv");
    await button("세부 조건 닫기").click();
    await select("후보").click();
    await page.getByRole("option", { name: "R2" }).click();
    await button("조건 확인").click();
    expect(save).toHaveBeenCalledWith(
      "comparisons.check",
      expect.objectContaining({
        version: "v1",
        claim: "c1",
        base: expect.objectContaining({ record: 4 }),
        candidates: [expect.objectContaining({ record: 3 })],
      }),
    );
    await expect.element(dialog).not.toBeInTheDocument();
  },
);

it("shows mismatch reasons and measurement values and prepares a question", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(360, 720);
  await using _screen = await render(savedComparison(2, 3).element);
  const dialog = page.getByRole("dialog");
  await expect.element(dialog.getByText("조건 불일치")).toBeVisible();
  await expect.element(dialog.getByText("12 → 9 ms")).toBeVisible();
  expect(dialog.element().textContent).not.toContain("개선율");
  const table = dialog.getByRole("table", { name: "비교 조건" });
  await expect.element(table.getByRole("rowheader", { name: "깊이 비용" })).toBeVisible();
  expect(
    table
      .getByRole("cell")
      .all()
      .map((cell) => cell.element().textContent),
  ).toEqual(["포함", "사전 계산"]);
  expect(
    table
      .getByRole("columnheader")
      .all()
      .map((cell) => cell.element().textContent),
  ).toEqual(["항목", "기준", "후보"]);
  const fields = [dialog.getByText("조건 불일치"), table, dialog.getByText("12 → 9 ms")];
  const top = fields.map((field) => field.element().getBoundingClientRect().top);
  expect(top).toEqual(top.toSorted((a, b) => a - b));
  await dialog.getByRole("button", { name: "조건 질문 작성" }).click();
  await expect
    .element(page.getByPlaceholder("질문이나 리뷰 의견을 남겨 주세요"))
    .toHaveValue("깊이 비용 조건을 맞춘 결과가 있나요?");
});

it("keeps archived comparisons read-only", async () => {
  using _locale = researchLocaleScope("en");
  await using _screen = await render(savedComparison(2, 3, true).element);
  const dialog = page.getByRole("dialog");
  await expect.element(dialog.getByText("Conditions differ")).toBeVisible();
  await expect.element(dialog.getByRole("table", { name: "Comparison conditions" })).toBeVisible();
  await expect.element(dialog.getByRole("button", { name: "Change conditions" })).toBeDisabled();
  await expect.element(dialog.getByRole("button", { name: "Ask about conditions" })).toBeDisabled();
});

it("opens a new comparison directly in the editor", async () => {
  using _locale = researchLocaleScope("ko");
  const { element, save } = report(true, { panel: "compare", claimId: "c1", versionId: "v1" });
  await using _screen = await render(element);
  const dialog = page.getByRole("dialog", { name: "조건 비교 추가" });
  await expect.element(dialog.getByRole("button", { name: "조건 확인" })).toBeEnabled();
  expect(dialog.getByRole("combobox").all()).toHaveLength(2);
  expect(dialog.getByRole("button", { name: "조건 변경" }).query()).toBeNull();
  await dialog.getByRole("button", { name: "조건 확인" }).click();
  expect(save).toHaveBeenCalledWith(
    "comparisons.check",
    expect.objectContaining({
      base: expect.objectContaining({ record: 2, column: 2 }),
      candidates: [expect.objectContaining({ record: 3 })],
    }),
  );
});

it("keeps every saved candidate when a different row changes and flags missing conditions", async () => {
  using _locale = researchLocaleScope("ko");
  const { element, props, save } = savedComparison(4, 5);
  const pair = props.state.comparisons[0]!;
  const other = savedComparison(2, 3).props.state.comparisons[0]!;
  const metrics = pair.metrics!;
  pair.candidates.push(other.candidates[0]!);
  metrics.push(other.metrics![1]!);
  metrics[1]!.conditions.depth = "";
  pair.results = compare(pair.question, metrics[0]!, metrics.slice(1), pair.vary);
  await using _screen = await render(element);
  const dialog = page.getByRole("dialog");
  await expect.element(dialog.getByText("기록 부족")).toBeVisible();
  await expect.element(dialog.getByText("조건 불일치")).toBeVisible();
  expect(dialog.getByRole("table").all()).toHaveLength(2);
  await expect
    .element(dialog.getByRole("table").first().getByRole("cell", { name: "미기록" }))
    .toBeVisible();
  await dialog.getByRole("button", { name: "조건 변경" }).click();
  const first = dialog.getByRole("combobox", { name: "후보 1" });
  const second = dialog.getByRole("combobox", { name: "후보 2" });
  await expect.element(first).toHaveTextContent("R4");
  await expect.element(second).toHaveTextContent("R2");
  await first.click();
  await page.getByRole("option", { name: "R1" }).click();
  await dialog.getByRole("button", { name: "조건 확인" }).click();
  expect(save).toHaveBeenCalledWith(
    "comparisons.check",
    expect.objectContaining({
      candidates: [expect.objectContaining({ record: 2 }), expect.objectContaining({ record: 3 })],
    }),
  );
});

it.each(["ko", "en"] as const)(
  "finds only visible report text in %s, scrolls both ways and restores focus",
  async (locale) => {
    using _locale = researchLocaleScope(locale);
    const ko = locale === "ko";
    await page.viewport(ko ? 320 : 896, 640);
    const { props } = report(true);
    const text = "# Alpha 결과\n" + "본문\n".repeat(80) + "ALPHA 결과";
    const run = props.run;
    props.run = async <T,>(method: string, input?: Input) =>
      method === "document" && input?.file === "report.md"
        ? ({ text } as T)
        : run<T>(method, input);
    using app = workbench(props);
    await using screen = await render(app.element);
    await expect
      .element(screen.getByRole("heading", { name: ko ? "표 분석" : "Table analysis" }))
      .toBeVisible();
    const paper = screen.container.querySelector<HTMLElement>("[data-review=paper]")!;
    const pane = paper.closest<HTMLElement>("[data-review=content]")!;
    const input = screen.getByRole("searchbox", { name: ko ? "본문에서 찾기" : "Find in report" });
    const shortcut = ko ? "{Control>}f{/Control}" : "{Meta>}f{/Meta}";
    paper.focus();
    await userEvent.keyboard(shortcut);
    await expect.element(input).toHaveFocus();
    const find = screen.getByRole("search");
    expect(find.element().getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
    await input.fill("alpha 결과");
    await expect.element(find.getByText("1/2")).toBeVisible();
    const first = pane.scrollTop;
    await userEvent.keyboard("{Enter}");
    await expect.element(find.getByText("2/2")).toBeVisible();
    expect(pane.scrollTop).toBeGreaterThan(first);
    expect(CSS.highlights.get("ntpo-report-find-active")?.size).toBe(1);
    expect(window.getSelection()?.isCollapsed).toBe(true);
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
    await expect.element(find.getByText("1/2")).toBeVisible();
    expect(pane.scrollTop).toBeLessThanOrEqual(first);
    await input.fill("#");
    await expect.element(find.getByText("0/0")).toBeVisible();
    await expect
      .element(find.getByRole("button", { name: ko ? "다음 결과" : "Next match" }))
      .toBeDisabled();
    await userEvent.keyboard(shortcut);
    await userEvent.keyboard("ALPHA");
    await expect.element(find.getByText("1/2")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    expect(input.query()).toBeNull();
    expect(document.activeElement).toBe(paper);
    expect(CSS.highlights.has("ntpo-report-find-active")).toBe(false);
    const reading = paper.cloneNode(true) as HTMLElement;
    reading.querySelectorAll("[data-generated]").forEach((node) => node.remove());
    expect(reading.textContent).toBe(text);
    await userEvent.keyboard("{ControlOrMeta>}k{/ControlOrMeta}");
    const dialog = page.getByRole("dialog", { name: ko ? "검색" : "Search" });
    await expect
      .element(dialog.getByText(ko ? "지난 기록 포함" : "Include past records"))
      .toBeVisible();
    await userEvent.keyboard(shortcut);
    expect(input.query()).toBeNull();
    await userEvent.keyboard("{Escape}");
  },
);

it("leaves other controls alone and clears find on source and file changes", async () => {
  using _locale = researchLocaleScope("ko");
  const { element } = report();
  await using screen = await render(
    <>
      <input aria-label="다른 입력" />
      {element}
    </>,
  );
  const input = screen.getByRole("searchbox", { name: "본문에서 찾기" });
  const shortcut = "{Control>}f{/Control}";
  const sources = {
    click: async () => {
      await screen.getByRole("button", { name: "검토 메뉴" }).click();
      await page.getByRole("menuitem", { name: "자료 보기" }).click();
    },
  };
  await expect.element(screen.getByText(/R2가 R1보다/)).toBeVisible();
  await screen.getByRole("textbox").click();
  await userEvent.keyboard(shortcut);
  expect(input.query()).toBeNull();
  const paper = screen.container.querySelector<HTMLElement>("[data-review=paper]")!;
  paper.focus();
  await userEvent.keyboard(shortcut);
  await input.fill("계산");
  await expect.element(screen.getByText("1/2")).toBeVisible();
  await sources.click();
  await page.getByRole("menuitem", { name: "원문 보기" }).click();
  await expect.element(input).not.toBeInTheDocument();
  expect(CSS.highlights.has("ntpo-report-find")).toBe(false);
  paper.focus();
  await userEvent.keyboard(shortcut);
  await input.fill("#");
  await expect.element(screen.getByText("1/3")).toBeVisible();
  await screen.getByRole("button", { name: "이전 결과" }).click();
  await expect.element(screen.getByText("3/3")).toBeVisible();
  await sources.click();
  await page.getByRole("menuitem", { name: "timings.csv" }).click();
  await expect.element(input).not.toBeInTheDocument();
  await userEvent.keyboard(shortcut);
  expect(input.query()).toBeNull();
});

it("respects inactive workspaces, focused menus, and version changes", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(360, 720);
  using app = workbench(report(false, null, true).props);
  await using screen = await render(
    <div data-workspace-area="review" tabIndex={-1}>
      {app.element}
    </div>,
  );
  await expect.element(screen.getByRole("heading", { name: "표 분석" })).toBeVisible();
  const area = screen.container.querySelector<HTMLElement>("[data-workspace-area=review]")!;
  const find = screen.getByRole("searchbox", { name: "본문에서 찾기" });
  const shortcut = "{Control>}f{/Control}";
  area.focus();
  area.dataset.workspaceUnavailable = "true";
  await userEvent.keyboard(shortcut);
  expect(find.query()).toBeNull();
  delete area.dataset.workspaceUnavailable;
  const more = screen.getByRole("button", { name: "검토 메뉴" });
  more.element().focus();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(page.getByRole("menuitem", { name: "자료 보기" })).toHaveFocus();
  await userEvent.keyboard(shortcut);
  expect(find.query()).toBeNull();
  await userEvent.keyboard("{Escape}");
  await expect.element(more).toHaveFocus();
  area.focus();
  await userEvent.keyboard(shortcut);
  await find.fill("계산");
  await expect.element(screen.getByText("1/2")).toBeVisible();
  await more.click();
  await page.getByRole("menuitem", { name: "버전 2" }).click();
  await page.getByRole("menuitemradio", { name: /버전 1/ }).click();
  await expect.element(find).not.toBeInTheDocument();
  expect(CSS.highlights.has("ntpo-report-find")).toBe(false);
  await expect.element(screen.getByText("버전 1", { exact: true })).toBeInTheDocument();
});
