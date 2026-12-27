import "~/index.css";

import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { InlineChartView } from "~/components/chat/InlineChartView";
import type { InlineChartSpec } from "~/components/chat/markdownChartModel";
import { ToastProvider } from "~/components/ui/toast";
import { render } from "../../../test/render";
import { experimentMemoryScope } from "./experimentMemory.testkit";
import { useExperimentMemoryStore } from "./experimentMemoryStore";
import { SaveExperimentMemoryButton } from "./SaveExperimentMemoryButton";

vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  useQuietThreadShell: () => ({ projectId: "mine" }),
}));

const message = [
  "## 배치 크기 512 실험",
  "- 결과: 메모리 부족으로 중단했어요",
  "- 메모: 256을 넘기지 않기",
].join("\n");

it("prefills the review from the message and saves what the person corrected", async () => {
  using _memory = experimentMemoryScope();
  await using screen = await render(
    <ToastProvider>
      <SaveExperimentMemoryButton messageText={message} projectKey="mine" threadId="thread-1" />
    </ToastProvider>,
  );
  await screen.getByRole("button", { name: "실험 기록으로 저장" }).click();
  const dialog = page.getByRole("dialog");
  const title = dialog.getByRole("textbox", { name: "제목" });
  await expect.element(title).toHaveValue("배치 크기 512 실험");
  await expect
    .element(dialog.getByRole("button", { name: "실패", exact: true, pressed: true }))
    .toBeVisible();
  await expect.element(dialog.getByRole("switch", { name: "재시도 금지" })).toBeChecked();
  await expect
    .element(dialog.getByRole("textbox", { name: "메모" }))
    .toHaveValue("256을 넘기지 않기");

  await title.fill("배치 512는 메모리 부족");
  await dialog.getByRole("textbox", { name: "변경" }).fill("batch 256 → 512");
  await dialog.getByRole("button", { name: "저장", exact: true }).click();
  await expect.element(page.getByText("실험 기록에 저장했어요")).toBeVisible();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(useExperimentMemoryStore.getState().entries).toMatchObject([
    {
      projectKey: "mine",
      threadId: "thread-1",
      verdict: "failure",
      doNotRetry: true,
      title: "배치 512는 메모리 부족",
      change: "batch 256 → 512",
      result: "메모리 부족으로 중단했어요",
      lesson: "256을 넘기지 않기",
    },
  ]);
});

it("does not carry the retry ban over to a success", async () => {
  using _memory = experimentMemoryScope();
  await using screen = await render(
    <SaveExperimentMemoryButton messageText={message} projectKey="mine" />,
  );
  await screen.getByRole("button", { name: "실험 기록으로 저장" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "성공", exact: true }).click();
  await expect.element(dialog.getByRole("switch")).not.toBeInTheDocument();
  await dialog.getByRole("button", { name: "저장", exact: true }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(useExperimentMemoryStore.getState().entries).toMatchObject([
    { verdict: "success", doNotRetry: false },
  ]);
});

it("keeps the review open and says so when browser storage is full", async () => {
  using _memory = experimentMemoryScope();
  await using screen = await render(
    <SaveExperimentMemoryButton messageText={message} projectKey="mine" />,
  );
  await screen.getByRole("button", { name: "실험 기록으로 저장" }).click();
  using _full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "저장", exact: true }).click();
  await expect
    .element(dialog.getByRole("alert"))
    .toMatchTextContent(/저장하지 못했어요. 브라우저에 저장하지 못해서/);
  await expect
    .element(dialog.getByRole("textbox", { name: "제목" }))
    .toHaveValue("배치 크기 512 실험");
  expect(useExperimentMemoryStore.getState().entries).toEqual([]);
});

it("offers saving on a chart with measured values and not on headline numbers or a running job", async () => {
  using _memory = experimentMemoryScope();
  const chart = (spec: InlineChartSpec) => (
    <InlineChartView
      spec={spec}
      pinContext={{
        code: "{}",
        language: "ntpo-chart",
        threadRef: scopeThreadRef(EnvironmentId.make("env"), ThreadId.make("thread-1")),
      }}
    />
  );
  const save = page.getByRole("button", { name: "실험 기록으로 저장" });
  await using screen = await render(
    chart({ kind: "kpi", items: [{ label: "정확도", value: "91%" }] }),
  );
  await expect.element(screen.getByRole("button", { name: "보고서에 고정" })).toBeVisible();
  await expect.element(save).not.toBeInTheDocument();
  await screen.rerender(chart({ kind: "monitor", status: "running", progressPct: 40 }));
  await expect.element(save).not.toBeInTheDocument();

  await screen.rerender(
    chart({
      kind: "compare",
      title: "KV 캐시 적용",
      items: [{ label: "p95", before: "142ms", after: "61ms" }],
    }),
  );
  await save.click();
  await expect
    .element(page.getByRole("dialog").getByRole("textbox", { name: "결과" }))
    .toHaveValue("p95 142ms → 61ms");
});
