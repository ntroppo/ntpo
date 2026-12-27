import "~/index.css";

import { useRef } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { ComposerHandleContext, type ComposerHandleRef } from "~/composerHandleContext";
import { getResearchLocale, setResearchLocale } from "~/research/i18n";
import { usePinnedVisualsStore } from "~/research/study/pinnedVisualsStore";
import { render } from "../../../test/render";
import { MarkdownChartBlock } from "./MarkdownChartBlock";
import { MarkdownTable } from "./MarkdownTable";

function withKoreanLocale() {
  const prev = getResearchLocale();
  setResearchLocale("ko");
  return {
    [Symbol.dispose]() {
      setResearchLocale(prev);
    },
  };
}

it("renders bar chart fenced block and toggles cleanly to code view", async () => {
  using _locale = withKoreanLocale();
  const code = JSON.stringify({
    type: "bar",
    title: "응답 지연 비교",
    unit: "ms",
    items: [
      { label: "기존", value: 120 },
      { label: "배치 처리", value: 84, baseline: 120 },
    ],
  });

  await using screen = await render(
    <MarkdownChartBlock
      code={code}
      language="ntpo-chart"
      fenceTitle={null}
      theme="dark"
      isStreaming={false}
    >
      <pre>{code}</pre>
    </MarkdownChartBlock>,
  );

  await expect.element(screen.getByText("응답 지연 비교")).toBeVisible();
  await expect.element(screen.getByText("84ms")).toBeVisible();
  await expect.element(screen.getByText("-30.0%")).toBeVisible();

  await screen.getByRole("button", { name: "코드 보기" }).click();
  await expect.element(screen.getByText(/배치 처리/)).toBeVisible();
  await screen.getByRole("button", { name: "차트 보기" }).click();
  await expect.element(screen.getByText("응답 지연 비교")).toBeVisible();
});

it("renders line chart and switches between line and bar modes", async () => {
  using _locale = withKoreanLocale();
  const code = JSON.stringify({
    type: "line",
    title: "학습 정확도 추이",
    unit: "%",
    labels: ["Ep 1", "Ep 2", "Ep 3"],
    series: [
      { name: "Train", values: [88, 92, 95] },
      { name: "Val", values: [84, 89, 91] },
    ],
  });

  await using screen = await render(
    <MarkdownChartBlock
      code={code}
      language="chart"
      fenceTitle={null}
      theme="dark"
      isStreaming={false}
    >
      <pre>{code}</pre>
    </MarkdownChartBlock>,
  );

  await expect.element(screen.getByText("학습 정확도 추이")).toBeVisible();
  await expect.element(screen.getByRole("img", { name: "학습 정확도 추이" })).toBeVisible();
  await screen.getByRole("button", { name: "막대" }).click();
  await expect.element(screen.getByText("95%")).toBeVisible();
});

it("shows the hovered point's values over the line chart, with a dash for a gap", async () => {
  using _locale = withKoreanLocale();
  const code = JSON.stringify({
    type: "line",
    title: "손실",
    labels: ["Ep 1", "Ep 2", "Ep 3"],
    series: [
      { name: "Train", values: [0.9, 0.5, 0.3] },
      { name: "Val", values: [1.1, null, 0.6] },
    ],
  });
  await using screen = await render(
    <MarkdownChartBlock
      code={code}
      language="chart"
      fenceTitle={null}
      theme="dark"
      isStreaming={false}
    >
      <pre>{code}</pre>
    </MarkdownChartBlock>,
  );
  const tooltip = () => screen.container.querySelector("[data-chart-tooltip]");
  const chart = screen.getByRole("img", { name: "손실" });
  await expect.element(chart).toBeVisible();
  expect(tooltip()).toBeNull();

  await chart.hover();
  await vi.waitFor(() => expect(tooltip()?.textContent).toBe("Ep 2Train0.5Val–"));
  await screen.getByText("손실").hover();
  await vi.waitFor(() => expect(tooltip()).toBeNull());
});

it("renders KPI metrics block and falls back to code on invalid JSON", async () => {
  using _locale = withKoreanLocale();
  const valid = JSON.stringify({
    metrics: [
      { label: "정확도", value: "94.2%", delta: "+2.1%" },
      { label: "지연", value: "84ms", delta: "-30%" },
    ],
  });

  {
    await using screen = await render(
      <MarkdownChartBlock
        code={valid}
        language="ntpo-metrics"
        fenceTitle={null}
        theme="dark"
        isStreaming={false}
      >
        <pre>{valid}</pre>
      </MarkdownChartBlock>,
    );
    await expect.element(screen.getByText("94.2%")).toBeVisible();
    await expect.element(screen.getByText("+2.1%")).toBeVisible();
  }

  const broken = "{not valid json";
  await using screen = await render(
    <MarkdownChartBlock
      code={broken}
      language="ntpo-chart"
      fenceTitle={null}
      theme="dark"
      isStreaming={false}
    >
      <pre>{broken}</pre>
    </MarkdownChartBlock>,
  );
  await expect.element(screen.getByText(broken)).toBeVisible();
  await expect.element(page.getByRole("button", { name: "코드 보기" })).not.toBeInTheDocument();
});

it("adds 1-click chart toggle only for numeric tables", async () => {
  using _locale = withKoreanLocale();
  {
    await using screen = await render(
      <MarkdownTable>
        <thead>
          <tr>
            <th>모델</th>
            <th>지연 시간</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Small</td>
            <td>12 ms</td>
          </tr>
          <tr>
            <td>Large</td>
            <td>48 ms</td>
          </tr>
        </tbody>
      </MarkdownTable>,
    );

    const chartButton = screen.getByRole("button", { name: "차트로 보기" });
    await expect.element(chartButton).toBeVisible();
    await chartButton.click();
    await expect.element(screen.getByText("48ms")).toBeVisible();
    await screen.getByRole("button", { name: "표 보기" }).click();
    await expect.element(screen.getByRole("cell", { name: "48 ms" })).toBeVisible();
  }

  await using _screen = await render(
    <MarkdownTable>
      <thead>
        <tr>
          <th>항목</th>
          <th>상태</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Alpha</td>
          <td>준비됨</td>
        </tr>
        <tr>
          <td>Beta</td>
          <td>대기 중</td>
        </tr>
      </tbody>
    </MarkdownTable>,
  );
  await expect.element(page.getByRole("button", { name: "차트로 보기" })).not.toBeInTheDocument();
});

it("renders Before/After compare card with deltas and summary", async () => {
  using _locale = withKoreanLocale();
  const code = JSON.stringify({
    type: "compare",
    title: "최적화 전후 비교",
    beforeLabel: "기존",
    afterLabel: "개선",
    items: [
      { label: "p95 지연", before: "142ms", after: "61ms", delta: "-57%", tone: "positive" },
      { label: "정확도", before: "91.8%", after: "92.3%", delta: "+0.5%p", tone: "positive" },
    ],
    summary: "정확도를 유지하면서 지연 시간을 절반 이상 줄였어요.",
  });

  await using screen = await render(
    <MarkdownChartBlock
      code={code}
      language="ntpo-compare"
      fenceTitle={null}
      theme="dark"
      isStreaming={false}
    >
      <pre>{code}</pre>
    </MarkdownChartBlock>,
  );

  await expect.element(screen.getByText("최적화 전후 비교")).toBeVisible();
  await expect.element(screen.getByText("142ms")).toBeVisible();
  await expect.element(screen.getByText("61ms")).toBeVisible();
  await expect.element(screen.getByText("-57%")).toBeVisible();
  await expect
    .element(screen.getByText("정확도를 유지하면서 지연 시간을 절반 이상 줄였어요."))
    .toBeVisible();
});

const actionCode = JSON.stringify({
  type: "bar",
  title: "배치 크기",
  items: [{ label: "기존", value: 120 }],
  actions: [
    { label: "파라미터 조정", prompt: "배치 크기를 바꿔서 다시 측정해 주세요", variant: "primary" },
  ],
});

const actionChart = (
  <MarkdownChartBlock
    code={actionCode}
    language="ntpo-chart"
    fenceTitle={null}
    theme="dark"
    isStreaming={false}
  >
    <pre>{actionCode}</pre>
  </MarkdownChartBlock>
);

it("pins a chart to the report and unpins it from the same button", async () => {
  using _locale = withKoreanLocale();
  using cleanup = new DisposableStack();
  usePinnedVisualsStore.getState().clearPinnedVisuals();
  cleanup.defer(() => usePinnedVisualsStore.getState().clearPinnedVisuals());
  await using screen = await render(actionChart);

  await screen.getByRole("button", { name: "보고서에 고정" }).click();
  const pinned = screen.getByRole("button", { name: "고정됨", pressed: true });
  await expect.element(pinned).toBeVisible();
  expect(usePinnedVisualsStore.getState().items).toMatchObject([
    { kind: "chart", title: "배치 크기", code: actionCode, language: "ntpo-chart" },
  ]);

  await pinned.click();
  await expect.element(screen.getByRole("button", { name: "보고서에 고정" })).toBeVisible();
  expect(usePinnedVisualsStore.getState().items).toEqual([]);
});

it("adds a follow-up prompt after the draft without sending it", async () => {
  using _locale = withKoreanLocale();
  const onSubmit = vi.fn();
  await using screen = await render(
    <form onSubmit={onSubmit}>
      {actionChart}
      <textarea aria-label="메시지" defaultValue="초안" />
    </form>,
  );
  await screen.getByRole("button", { name: "파라미터 조정" }).click();
  const composer = screen.getByRole("textbox", { name: "메시지" });
  await expect.element(composer).toHaveValue("초안\n배치 크기를 바꿔서 다시 측정해 주세요");
  await expect.element(composer).toHaveFocus();
  expect(onSubmit).not.toHaveBeenCalled();
});

it("fills the chat's own composer rather than another field on the page", async () => {
  using _locale = withKoreanLocale();
  const insertTextAtEnd = vi.fn(() => true);
  const focusAtEnd = vi.fn();
  function Chat() {
    const ref = useRef({ insertTextAtEnd, focusAtEnd }) as unknown as ComposerHandleRef;
    return <ComposerHandleContext value={ref}>{actionChart}</ComposerHandleContext>;
  }
  await using screen = await render(
    <>
      <textarea aria-label="댓글" />
      <Chat />
    </>,
  );
  await screen.getByRole("button", { name: "파라미터 조정" }).click();
  expect(insertTextAtEnd).toHaveBeenCalledWith("배치 크기를 바꿔서 다시 측정해 주세요", {
    ensureLeadingBoundary: true,
  });
  expect(focusAtEnd).toHaveBeenCalled();
  await expect.element(screen.getByRole("textbox", { name: "댓글" })).toHaveValue("");
});

it("renders a job monitor whose fence alone names its kind, and its follow-up action", async () => {
  using _locale = withKoreanLocale();
  const code = JSON.stringify({
    title: "ResNet-50 학습",
    status: "running",
    progressPct: 42,
    stepLabel: "Epoch 21/50",
    eta: "1h 20m",
    metrics: [{ label: "학습률", value: "3e-4" }],
    loss: [2.31, 1.4, 0.92],
    actions: [{ label: "로그 보기", prompt: "최근 로그를 보여 주세요" }],
  });
  await using screen = await render(
    <>
      <MarkdownChartBlock
        code={code}
        language="ntpo-monitor"
        fenceTitle={null}
        theme="dark"
        isStreaming={false}
      >
        <pre>{code}</pre>
      </MarkdownChartBlock>
      <textarea aria-label="메시지" />
    </>,
  );

  await expect.element(screen.getByText("진행 중")).toBeVisible();
  await expect
    .element(screen.getByRole("progressbar", { name: "진행률" }))
    .toHaveAttribute("aria-valuenow", "42");
  await expect.element(screen.getByText("Epoch 21/50")).toBeVisible();
  await expect.element(screen.getByText("3e-4")).toBeVisible();
  await expect.element(screen.getByRole("img", { name: "손실 2.31 → 0.92" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "보고서에 고정" })).toBeVisible();

  await screen.getByRole("button", { name: "로그 보기" }).click();
  await expect
    .element(screen.getByRole("textbox", { name: "메시지" }))
    .toHaveValue("최근 로그를 보여 주세요");
});
