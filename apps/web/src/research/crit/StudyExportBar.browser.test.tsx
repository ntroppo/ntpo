import "~/index.css";
import { EnvironmentId, type StudyView } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

const state = vi.hoisted(() => ({ configs: new Map<string, { experimentLog?: boolean }>() }));

vi.mock(import("~/state/entities"), async (original) => ({
  ...(await original()),
  useServerConfigs: (() => state.configs) as never,
}));

import { render } from "../../../test/render";
import { experimentLogServer, serverLogEntry } from "../memory/experimentLogServer.testkit";
import { experimentMemoryScope } from "../memory/experimentMemory.testkit";
import { captureBoard } from "../shell/researchBoard.testkit";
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
const projectBar = (
  <StudyExportBar view={view} runs={[]} secondaryMetrics={[]} projectKey="mine" ko />
);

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

it("prints this project's pins, and its experiment log only once it is asked for", async () => {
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
  await using screen = await render(projectBar);
  using _append = framePrint(print);
  const printed = async () => {
    print.mockClear();
    await screen.getByRole("button", { name: "인쇄 / PDF" }).click();
    await vi.waitFor(() => expect(print).toHaveBeenCalledOnce());
    const frame = document.querySelector<HTMLIFrameElement>("iframe[srcdoc]");
    const texts = (selector: string) =>
      [...(frame?.contentDocument?.querySelectorAll(selector) ?? [])].map(
        (node) => node.textContent,
      );
    const report = { figures: texts("figure svg"), steps: texts(".flow li strong") };
    frame?.contentWindow?.dispatchEvent(new Event("afterprint"));
    return report;
  };
  expect(await printed()).toEqual({ figures: ["우리 구조도"], steps: [] });
  await screen.getByRole("button", { name: "내보내기" }).click();
  await page.getByRole("menuitemcheckbox", { name: "프로젝트 실험 기록 포함 (1건)" }).click();
  await userEvent.keyboard("{Escape}");
  expect(await printed()).toEqual({ figures: ["우리 구조도"], steps: ["우리 실험"] });
});

it("leaves the project's experiment log out of a shared HTML file until it is opted in", async () => {
  using _memory = experimentMemoryScope([
    { title: "우리 실험" },
    { title: "다른 실험", projectKey: "other" },
  ]);
  const files: Blob[] = [];
  await using screen = await render(projectBar);
  using _url = vi.spyOn(URL, "createObjectURL").mockImplementation((file) => {
    if (file instanceof Blob) files.push(file);
    return "blob:report";
  });
  using _click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const menu = screen.getByRole("button", { name: /^(내보내기|저장됨)$/ });
  const html = page.getByRole("menuitem", { name: "HTML 보고서" });
  const optIn = page.getByRole("menuitemcheckbox", { name: "프로젝트 실험 기록 포함 (1건)" });

  await menu.click();
  await expect.element(optIn).not.toBeChecked();
  await captureBoard("export-project-log");
  await html.click();
  await vi.waitFor(() => expect(files).toHaveLength(1));
  expect(await files[0]?.text()).not.toContain("우리 실험");

  await menu.click();
  await optIn.click();
  await expect.element(optIn).toBeChecked();
  await html.click();
  await vi.waitFor(() => expect(files).toHaveLength(2));
  const shared = await files[1]?.text();
  expect(shared).toContain("우리 실험");
  expect(shared).not.toContain("다른 실험");
});

it("offers no experiment log for a project that has none", async () => {
  using _memory = experimentMemoryScope([{ title: "다른 실험", projectKey: "other" }]);
  await using screen = await render(projectBar);
  await screen.getByRole("button", { name: "내보내기" }).click();
  await expect.element(page.getByRole("menuitem", { name: "HTML 보고서" })).toBeVisible();
  await expect.element(page.getByRole("menuitemcheckbox")).not.toBeInTheDocument();
});

it("offers the server's experiment log and says so when it cannot be read", async () => {
  state.configs = new Map([["export-log", { experimentLog: true }]]);
  using _memory = experimentMemoryScope([{ title: "이 기기의 기록" }]);
  using server = experimentLogServer([serverLogEntry(), serverLogEntry({ entryId: "e2" })]);
  server.offline = true;
  await using screen = await render(
    <StudyExportBar
      view={view}
      runs={[]}
      secondaryMetrics={[]}
      environmentId={EnvironmentId.make("export-log")}
      projectKey="mine"
      ko
    />,
  );
  await screen.getByRole("button", { name: "내보내기" }).click();
  const retry = page.getByRole("menuitem", { name: /실험 기록을 불러오지 못했어요/ });
  await expect.element(retry).toBeVisible();
  server.offline = false;
  await retry.click();
  await expect
    .element(page.getByRole("menuitemcheckbox", { name: "프로젝트 실험 기록 포함 (2건)" }))
    .toBeVisible();
});
