import "~/index.css";

import { scopedThreadKey, scopeThreadRef } from "@ntpo/client-runtime/environment";
import { type AssetResource, EnvironmentId, ThreadId } from "@ntpo/contracts";
import { FILE_TEXT_PREVIEW_MAX_BYTES } from "@ntpo/shared/filePreview";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { researchLocaleScope } from "~/research/harness.testkit";
import { usePinnedVisualsStore } from "~/research/study/pinnedVisualsStore";
import { captureBoard } from "~/research/shell/researchBoard.testkit";
import { useRightPanelStore } from "~/rightPanelStore";
import { render, stubGlobal } from "../../../test/render";
import { ToastProvider } from "../ui/toast";
import type { ExpandedImagePreview } from "./ExpandedImagePreview";
import { RemoteResultFilesTray } from "./RemoteResultFilesTray";

const access = vi.hoisted(() => ({ canReadFiles: true, projectId: null as string | null }));

const HOST = "https://environment.test";
function assetUrl(resource: AssetResource | null) {
  if (resource?._tag !== "workspace-file") return null;
  return `${HOST}/${resource.disposition ?? "inline"}/${resource.path}`;
}

vi.mock(import("~/assets/assetUrls"), async (original) => ({
  ...(await original()),
  useAssetUrlState: (_environmentId, resource) => {
    const url = assetUrl(resource);
    return url === null ? { _tag: "Loading" } : { _tag: "Success", url, expiresAt: 0 };
  },
  useAssetUrlRefresh: (_environmentId, resource) => async () => assetUrl(resource),
}));
vi.mock(import("~/state/entities"), async (original) => {
  const real = await original();
  return {
    ...real,
    useQuietThreadShell: ((ref) => {
      const shell = real.useQuietThreadShell(ref);
      return access.projectId === null ? shell : { ...shell, projectId: access.projectId };
    }) as typeof real.useQuietThreadShell,
  };
});
vi.mock(import("~/state/filesystem"), async (original) => ({
  ...(await original()),
  useFilesystemReadAccess: () => ({
    canReadFiles: access.canReadFiles,
    isPending: false,
    error: null,
  }),
}));

type Reply = (range: string | null) => Response;

/** Serves a body the way the asset route does, honoring the byte range in the request. */
const file =
  (body: string | Uint8Array<ArrayBuffer>): Reply =>
  (range) => {
    const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body;
    const [, start = "0", end = ""] = /^bytes=(\d+)-(\d*)$/.exec(range ?? "") ?? [];
    const part = bytes.slice(Number(start), end === "" ? undefined : Number(end) + 1);
    return new Response(part, {
      status: range === null ? 200 : 206,
      headers: { "Content-Length": String(part.length) },
    });
  };

function setup(replies: Record<string, Reply> = {}) {
  const cleanup = new DisposableStack();
  cleanup.use(researchLocaleScope("ko"));
  access.canReadFiles = true;
  access.projectId = null;
  const fetched = vi.fn<(url: string) => void>();
  cleanup.use(
    stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      fetched(url);
      const reply = replies[url.replace(/^https:\/\/[^/]+\/[^/]+\//, "")];
      return (
        reply?.(new Headers(init?.headers).get("range")) ?? new Response(null, { status: 404 })
      );
    }),
  );
  const saved: string[] = [];
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push(this.download);
  });
  cleanup.defer(() => click.mockRestore());
  return { fetched, saved, [Symbol.dispose]: () => cleanup.dispose() };
}

const threadRef = scopeThreadRef(EnvironmentId.make("result-env"), ThreadId.make("result-thread"));
const MESSAGE =
  "학습을 마쳤어요. `runs/loss_curve.png`, `runs/eval_metrics.csv`, `runs/train.log`에 저장했어요.";

const tray = (
  props: {
    messageText?: string;
    isStreaming?: boolean;
    onImageExpand?: (preview: ExpandedImagePreview) => void;
  } = {},
) => (
  <ToastProvider>
    <RemoteResultFilesTray
      messageText={MESSAGE}
      threadRef={threadRef}
      isStreaming={false}
      {...props}
    />
  </ToastProvider>
);
const chip = (name: string) => page.getByRole("button", { name, exact: true });

it("lists result files once the message settles, without reading any of them", async () => {
  using state = setup();
  await using screen = await render(tray({ isStreaming: true }));
  await expect.element(page.getByRole("group", { name: "결과 파일" })).not.toBeInTheDocument();

  await screen.rerender(tray());
  await expect.element(chip("loss_curve.png")).toBeVisible();
  await expect.element(chip("eval_metrics.csv")).toBeVisible();
  await expect.element(chip("train.log")).toBeVisible();
  expect(state.fetched).not.toHaveBeenCalled();

  await screen.rerender(tray({ messageText: "코드만 고쳤어요." }));
  await expect.element(page.getByRole("group", { name: "결과 파일" })).not.toBeInTheDocument();
});

it("shows a CSV as a table or a chart, and saves it from the preview or the chip", async () => {
  using state = setup({
    "runs/eval_metrics.csv": file("epoch,accuracy\n1,71.5\n2,80.25\n3,88\n"),
  });
  await using screen = await render(tray());

  await chip("eval_metrics.csv").click();
  await expect.element(page.getByRole("columnheader", { name: "accuracy" })).toBeVisible();
  await expect.element(page.getByRole("cell", { name: "80.25" })).toBeVisible();

  await chip("차트").click();
  await expect.element(page.getByRole("table")).not.toBeInTheDocument();
  expect(screen.container.querySelector("[data-inline-chart]")).not.toBeNull();

  await chip("내 PC에 저장").click();
  await vi.waitFor(() => expect(state.saved).toEqual(["eval_metrics.csv"]));
  expect(state.fetched).toHaveBeenLastCalledWith(`${HOST}/attachment/runs/eval_metrics.csv`);

  await chip("미리보기 닫기").click();
  await chip("eval_metrics.csv 내 PC에 저장").click();
  await vi.waitFor(() => expect(state.saved).toEqual(["eval_metrics.csv", "eval_metrics.csv"]));
});

it("explores a CSV by its columns and chart type", async () => {
  using _state = setup({
    "runs/eval_metrics.csv": file(
      "epoch,val_loss,accuracy,lr,f1,note\n1,0.89,71.5,3e-4,0.6,a\n2,0.5,80.25,2e-4,0.7,b\n3,0.34,88,1e-4,0.8,c\n",
    ),
  });
  await using screen = await render(tray());
  const kind = () =>
    screen.container.querySelector("[data-chart-kind]")?.getAttribute("data-chart-kind");
  const stats = page.getByRole("list", { name: "열 요약" });

  await chip("eval_metrics.csv").click();
  await chip("차트").click();
  const xAxis = page.getByRole("combobox", { name: "X축 열" });
  await expect.element(xAxis).toMatchTextContent("epoch");
  await expect.element(chip("val_loss")).toHaveAttribute("aria-pressed", "true");
  await expect.element(chip("accuracy")).toHaveAttribute("aria-pressed", "true");
  await expect.element(chip("epoch")).not.toBeInTheDocument();
  await expect.element(chip("note")).not.toBeInTheDocument();
  await expect
    .element(stats.getByText("val_loss: 최소 0.34 · 최대 0.89 · 변화 -61.8%"))
    .toBeVisible();
  await expect.element(chip("보고서에 고정")).toBeVisible();

  await chip("accuracy").click();
  await expect.element(stats.getByRole("listitem")).toHaveLength(1);
  await chip("lr").click();
  await expect.element(stats.getByText(/^lr: 최소 1e-4 · 최대 3e-4/)).toBeVisible();
  await chip("f1").click();
  await expect.element(chip("accuracy")).toBeDisabled();
  expect(screen.container.querySelectorAll("[data-chart-kind] path")).toHaveLength(3);

  expect(kind()).toBe("line");
  await chip("막대").click();
  await vi.waitFor(() => expect(kind()).toBe("bar"));
  await expect.element(page.getByText("3 · val_loss")).toBeInTheDocument();
  await chip("선형").click();
  await vi.waitFor(() => expect(kind()).toBe("line"));

  await xAxis.click();
  await page.getByRole("option", { name: "val_loss" }).click();
  await expect.element(xAxis).toMatchTextContent("val_loss");
  await expect.element(stats.getByRole("listitem")).toHaveLength(2);

  await chip("lr").click();
  await chip("f1").click();
  await expect.element(page.getByText("차트로 볼 Y축 열을 골라 주세요.")).toBeVisible();
});

it("offers a chart for a long CSV and says how much of it is drawn", async () => {
  const rows = Array.from({ length: 250 }, (_, row) => `${row},${row * 2}`).join("\n");
  using _state = setup({ "runs/eval_metrics.csv": file(`step,loss\n${rows}\n`) });
  await using _screen = await render(tray());
  await chip("eval_metrics.csv").click();
  await chip("차트").click();
  await expect.element(page.getByText("처음 200행 기준 · 값 200개 중 50개 표시")).toBeVisible();
});

it("charts repeated columns apart, breaks a line at a missing value and pins the scope", async () => {
  const rows = Array.from(
    { length: 250 },
    (_, row) => `${row},1,${row > 0 && row <= 20 ? "" : 2}`,
  ).join("\n");
  using _state = setup({
    "runs/eval_metrics.csv": file(`step,loss,loss\n${rows}\n`),
    "runs/units.csv": file("step,mixed\n1,5%\n2,7ms\n"),
  });
  await using screen = await render(
    tray({ messageText: "`runs/eval_metrics.csv`와 `runs/units.csv`를 만들었어요." }),
  );
  await chip("eval_metrics.csv").click();
  await chip("차트").click();
  await expect.element(chip("loss (2)")).toHaveAttribute("aria-pressed", "true");
  const scope = "처음 200행 기준 · 값 380개 중 95개 표시";
  await expect.element(page.getByText(scope)).toBeVisible();
  const hoverZones = screen.container.querySelectorAll("[data-chart-kind] rect");
  const second = hoverZones[1];
  if (!second) throw new Error("The chart has hover zones");
  await userEvent.hover(second);
  // The tooltip and the legend below it both mark the missing value.
  await expect.element(page.getByText("–", { exact: true }).last()).toBeVisible();
  expect(screen.container.querySelector("[data-chart-tooltip]")).toHaveTextContent(
    "4loss1loss (2)–",
  );
  await captureBoard("csv-explorer-gap");
  const lines = Array.from(
    screen.container.querySelectorAll("[data-chart-kind] path"),
    (path) => path.getAttribute("d")?.match(/M/g)?.length,
  );
  expect(lines).toEqual([1, 2]);

  await chip("보고서에 고정").click();
  await expect.element(chip("고정됨")).toBeVisible();
  expect(usePinnedVisualsStore.getState().items[0]?.code).toContain(scope);
  await chip("고정됨").click();

  await chip("units.csv").click();
  await chip("차트").click();
  await expect.element(page.getByText("mixed: 단위 혼재")).toBeVisible();
  await expect.element(page.getByText(/차트로 비교할 수 없어요/)).toBeVisible();
});

it("saves an explored CSV chart to the experiment log with the scope it covers", async () => {
  const rows = Array.from({ length: 250 }, (_, row) => `${row},${row + 1}`).join("\n");
  using _state = setup({ "runs/eval_metrics.csv": file(`step,loss\n${rows}\n`) });
  access.projectId = "mine";
  await using _screen = await render(tray());
  await chip("eval_metrics.csv").click();
  await chip("차트").click();
  await chip("실험 기록으로 저장").click();
  const dialog = page.getByRole("dialog");
  await expect
    .element(dialog.getByRole("textbox", { name: "제목" }))
    .toHaveValue("eval_metrics.csv");
  await expect
    .element(dialog.getByRole("textbox", { name: "결과" }))
    .toHaveValue("loss 1 → 200 (+19900.0%). 처음 200행 기준 · 값 200개 중 50개 표시");
  await expect
    .element(dialog.getByRole("button", { name: "보류", exact: true, pressed: true }))
    .toBeVisible();
});

it("counts the columns a wide table leaves out", async () => {
  const cells = Array.from({ length: 75 }, (_, index) => `c${index}`).join(",");
  using _state = setup({ "runs/eval_metrics.csv": file(`${cells}\n${cells}\n`) });
  await using _screen = await render(tray());
  await chip("eval_metrics.csv").click();
  await expect.element(page.getByText("60 / 75열 표시")).toBeVisible();
  await expect.element(page.getByRole("columnheader")).toHaveLength(60);
});

it("counts the rows a long table leaves out", async () => {
  const rows = Array.from({ length: 250 }, (_, row) => `${row},x`).join("\n");
  using _state = setup({ "runs/eval_metrics.csv": file(`step,note\n${rows}\n`) });
  await using _screen = await render(tray());
  await chip("eval_metrics.csv").click();
  await expect.element(page.getByText("200 / 250행 표시")).toBeVisible();
});

it("filters the log tail by keyword", async () => {
  using _state = setup({
    "runs/train.log": file("step 1 loss=2.3\nstep 2 loss=nan\nERROR: diverged\n"),
  });
  await using _screen = await render(tray());
  await chip("train.log").click();
  const tail = page.getByRole("region", { name: "train.log 마지막 부분" });
  const step1 = tail.getByText("step 1 loss=2.3");
  const step2 = tail.getByText("step 2 loss=nan");
  const failure = tail.getByText("ERROR: diverged");
  await expect.element(step1).toBeVisible();

  await userEvent.type(page.getByRole("searchbox", { name: "로그 필터" }), "diverged");
  await expect.element(step1).not.toBeInTheDocument();
  await expect.element(failure).toBeVisible();
  await chip("nan").click();
  await expect.element(step2).toBeVisible();
  await expect.element(failure).not.toBeInTheDocument();
  await chip("nan").click();
  await expect.element(step1).toBeVisible();
});

it("reads the end of a log that is over the text limit", async () => {
  // Three-byte characters make the tail start in the middle of one.
  const line = `${"가".repeat(100)}\n`;
  const count = Math.ceil((FILE_TEXT_PREVIEW_MAX_BYTES * 1.5) / 301);
  using _state = setup({
    "runs/train.log": file(`first line\n${line.repeat(count)}last line\n`),
  });
  await using _screen = await render(tray());
  await chip("train.log").click();
  await expect.element(page.getByText("last line", { exact: true })).toBeInViewport();
  await expect.element(page.getByText("마지막 200줄")).toBeVisible();
});

it("explains files it cannot preview and still saves them", async () => {
  using state = setup({
    "runs/eval_metrics.csv": () =>
      new Response("a,b", { headers: { "Content-Length": String(11 * 1024 * 1024) } }),
    "runs/weights.tsv": file(new Uint8Array([1, 0, 2])),
  });
  await using _screen = await render(
    tray({ messageText: `${MESSAGE} \`runs/weights.tsv\`도 있어요.` }),
  );
  await chip("eval_metrics.csv").click();
  await expect.element(page.getByText(/파일이 커서\(11\.0 MB\) 미리 볼 수 없어요/)).toBeVisible();
  await expect.element(chip("내 PC에 저장")).toBeEnabled();

  await chip("weights.tsv").click();
  await expect.element(page.getByText(/텍스트로 읽을 수 없는 파일이에요/)).toBeVisible();
  await chip("내 PC에 저장").click();
  await vi.waitFor(() => expect(state.saved).toEqual(["weights.tsv"]));

  await chip("train.log").click();
  await expect.element(page.getByText(/파일을 찾을 수 없어요/)).toBeVisible();
  await chip("내 PC에 저장").click();
  await expect.element(page.getByText("train.log 파일을 저장하지 못했어요")).toBeVisible();
});

it("loads a file that appears after the first attempt", async () => {
  const replies: Record<string, Reply> = {};
  using _state = setup(replies);
  await using _screen = await render(tray());
  await chip("train.log").click();
  await expect.element(page.getByText(/파일을 찾을 수 없어요/)).toBeVisible();
  replies["runs/train.log"] = file("step 1\n");
  await chip("다시 시도").click();
  await expect.element(page.getByText("step 1", { exact: true })).toBeVisible();
});

it("does not read files on a connection without file access", async () => {
  using state = setup({ "runs/train.log": file("secret\n") });
  access.canReadFiles = false;
  await using _screen = await render(tray());
  await chip("train.log").click();
  await expect.element(page.getByText(/파일을 읽을 권한이 없어요/)).toBeVisible();
  await expect.element(chip("내 PC에 저장")).toBeDisabled();
  expect(state.fetched).not.toHaveBeenCalled();
});

it("opens the selected file in the right panel", async () => {
  using _state = setup({ "runs/train.log": file("step 1\n") });
  await using _screen = await render(tray());
  await chip("train.log").click();
  await chip("우측 패널에서 열기").click();
  expect(useRightPanelStore.getState().byThreadKey[scopedThreadKey(threadRef)]).toMatchObject({
    isOpen: true,
    activeSurfaceId: "file:runs/train.log",
  });
});

it("draws a self-contained SVG inline and falls back to an image for one it would strip", async () => {
  const svg = (body: string) => `<svg viewBox="0 0 40 20" onload="alert(1)">${body}</svg>`;
  using _state = setup({
    "a.svg": file(svg("<script>alert(1)</script><text x='2' y='12'>Encoder</text>")),
    "b.svg": file(svg("<defs><path id='g' d='M0 0h9'/></defs><use href='#g'/>")),
  });
  await using screen = await render(tray({ messageText: "`a.svg`와 `b.svg`를 만들었어요." }));
  await chip("a.svg").click();
  await expect.element(page.getByText("Encoder")).toBeVisible();
  expect(screen.container.querySelector("script, [onload]")).toBeNull();

  // The stub host has no image to decode, so the fallback ends in the missing-file notice.
  await chip("b.svg").click();
  await expect.element(page.getByText(/파일을 찾을 수 없어요/)).toBeVisible();
  expect(screen.container.querySelector("path#g")).toBeNull();
});
