import "~/index.css";
import type { StudyView } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { experimentMemoryScope } from "../memory/experimentMemory.testkit";
import { usePinnedVisualsStore } from "../study/pinnedVisualsStore";
import { StudyExportBar } from "./StudyExportBar";

const view = {
  digest: "d",
  comparable: false,
  assessment: "inconclusive",
  material: {
    synthetic: false,
    question: "질문",
    execution: "completed",
    interpretation: "해석",
    limitation: "한계",
    next: "다음",
    comparison: { compatible: false, explanation: "", baseline: null, condition: null },
    checks: [],
    sources: [],
  },
  proposal: { target: "local", digest: "p", recipe: "r" },
} as unknown as StudyView;

const bar = <StudyExportBar view={view} runs={[]} secondaryMetrics={[]} ko />;

// The report prints from its own frame, so the test replaces print on that frame's window.
function framePrint(print: () => void) {
  const append = document.body.append.bind(document.body);
  return vi.spyOn(document.body, "append").mockImplementation((...nodes) => {
    append(...nodes);
    for (const node of nodes)
      if (node instanceof HTMLIFrameElement) {
        const { onload } = node;
        node.onload = (event) => {
          if (node.contentWindow) node.contentWindow.print = print;
          onload?.call(node, event);
        };
      }
  });
}

it("removes the print frame after printing", async () => {
  const print = vi.fn();
  await using screen = await render(bar);
  using _append = framePrint(print);
  await screen.getByRole("button", { name: "인쇄 / PDF" }).click();
  await vi.waitFor(() => expect(print).toHaveBeenCalledOnce());
  const frame = document.querySelector<HTMLIFrameElement>("iframe[srcdoc]");
  expect(frame?.contentDocument?.querySelector("script")).toBeNull();
  frame?.contentWindow?.dispatchEvent(new Event("afterprint"));
  expect(document.querySelector("iframe[srcdoc]")).toBeNull();
});

it("removes the frame and says so when the print dialog cannot open", async () => {
  await using screen = await render(bar);
  using _append = framePrint(() => {
    throw new Error("blocked");
  });
  await screen.getByRole("button", { name: "인쇄 / PDF" }).click();
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("인쇄 창을 열지 못했어요. HTML 보고서를 저장해서 인쇄해 주세요.");
  expect(document.querySelector("iframe[srcdoc]")).toBeNull();
});

it("opens the export menu with HTML and CSV options", async () => {
  await using screen = await render(bar);
  await screen.getByRole("button", { name: "내보내기" }).click();
  await expect.element(page.getByRole("menuitem", { name: "HTML 보고서" })).toBeVisible();
  await expect.element(page.getByRole("menuitem", { name: "CSV 데이터" })).toBeVisible();
});

it("says so when a copy is refused", async () => {
  await using screen = await render(bar);
  using _write = vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
  using _exec = vi.spyOn(document, "execCommand").mockReturnValue(false);
  await screen.getByRole("button", { name: "복사" }).click();
  await page.getByRole("menuitem", { name: "LaTeX 표" }).click();
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("클립보드에 복사하지 못했어요.");
});

it("prints this project's pins and experiment log and leaves other projects' out", async () => {
  using _memory = experimentMemoryScope([
    { title: "우리 실험" },
    { title: "다른 실험", projectKey: "other" },
  ]);
  const store = usePinnedVisualsStore.getState();
  using cleanup = new DisposableStack();
  cleanup.defer(() => store.clearPinnedVisuals());
  store.clearPinnedVisuals();
  const pin = (title: string, projectKey: string) =>
    store.pinVisual({
      kind: "svg",
      title,
      code: `<svg viewBox="0 0 9 9"><text>${title}</text></svg>`,
      language: "svg",
      projectKey,
    });
  pin("우리 구조도", "mine");
  pin("다른 구조도", "other");
  const print = vi.fn();
  await using screen = await render(
    <StudyExportBar view={view} runs={[]} secondaryMetrics={[]} projectKey="mine" ko />,
  );
  using _append = framePrint(print);
  await screen.getByRole("button", { name: "인쇄 / PDF" }).click();
  await vi.waitFor(() => expect(print).toHaveBeenCalledOnce());
  const frame = document.querySelector<HTMLIFrameElement>("iframe[srcdoc]");
  const figures = [...(frame?.contentDocument?.querySelectorAll("figure svg") ?? [])];
  expect(figures.map((figure) => figure.textContent)).toEqual(["우리 구조도"]);
  const steps = [...(frame?.contentDocument?.querySelectorAll(".flow li strong") ?? [])];
  expect(steps.map((step) => step.textContent)).toEqual(["우리 실험"]);
  frame?.contentWindow?.dispatchEvent(new Event("afterprint"));
});
