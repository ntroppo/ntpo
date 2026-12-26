import "~/index.css";

import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { getResearchLocale, setResearchLocale } from "~/research/i18n";
import { usePinnedVisualsStore } from "~/research/study/pinnedVisualsStore";
import { render } from "../../../test/render";
import { MarkdownSvgBlock } from "./MarkdownSvgBlock";

function withKoreanLocale() {
  const prev = getResearchLocale();
  setResearchLocale("ko");
  return {
    [Symbol.dispose]() {
      setResearchLocale(prev);
    },
  };
}

it("renders sanitized SVG inline and toggles cleanly to code view", async () => {
  using _locale = withKoreanLocale();
  const code = `<svg viewBox="0 0 280 90" onload="alert(1)">
    <script>alert("xss")</script>
    <rect x="10" y="15" width="110" height="50" rx="8" fill="none" stroke="currentColor" stroke-width="1.5"/>
    <text x="65" y="45" text-anchor="middle" font-size="13" fill="currentColor">Client</text>
    <line x1="120" y1="40" x2="160" y2="40" stroke="currentColor" stroke-width="1.5"/>
    <rect x="160" y="15" width="110" height="50" rx="8" fill="none" stroke="currentColor" stroke-width="1.5"/>
    <text x="215" y="45" text-anchor="middle" font-size="13" fill="currentColor">SSH Host</text>
  </svg>`;

  await using screen = await render(
    <MarkdownSvgBlock
      code={code}
      language="ntpo-svg"
      fenceTitle="아키텍처"
      theme="dark"
      isStreaming={false}
    >
      <pre>{code}</pre>
    </MarkdownSvgBlock>,
  );

  await expect.element(screen.getByText("Client")).toBeVisible();
  await expect.element(screen.getByText("SSH Host")).toBeVisible();
  expect(document.querySelector("[data-inline-svg] script")).toBeNull();

  await screen.getByRole("button", { name: "코드 보기" }).click();
  await expect.element(screen.getByText(/viewBox="0 0 280 90"/)).toBeVisible();
  await screen.getByRole("button", { name: "도식 보기" }).click();
  await expect.element(screen.getByText("SSH Host")).toBeVisible();
});

it("falls back to highlighted code when SVG markup is invalid", async () => {
  using _locale = withKoreanLocale();
  const broken = "<div>not an svg</div>";
  await using screen = await render(
    <MarkdownSvgBlock
      code={broken}
      language="ntpo-svg"
      fenceTitle={null}
      theme="dark"
      isStreaming={false}
    >
      <pre>{broken}</pre>
    </MarkdownSvgBlock>,
  );
  await expect.element(screen.getByText(broken)).toBeVisible();
  await expect.element(page.getByRole("button", { name: "코드 보기" })).not.toBeInTheDocument();
});

it("pins a diagram to the report and unpins it from the same button", async () => {
  using _locale = withKoreanLocale();
  using cleanup = new DisposableStack();
  usePinnedVisualsStore.getState().clearPinnedVisuals();
  cleanup.defer(() => usePinnedVisualsStore.getState().clearPinnedVisuals());
  const code = `<svg viewBox="0 0 100 40"><text x="5" y="20">Client</text></svg>`;
  await using screen = await render(
    <MarkdownSvgBlock
      code={code}
      language="ntpo-svg"
      fenceTitle="구조도"
      theme="dark"
      isStreaming={false}
    >
      <pre>{code}</pre>
    </MarkdownSvgBlock>,
  );
  await screen.getByRole("button", { name: "보고서에 고정" }).click();
  const pinned = screen.getByRole("button", { name: "고정됨", pressed: true });
  await expect.element(pinned).toBeVisible();
  expect(usePinnedVisualsStore.getState().items).toMatchObject([
    { kind: "svg", title: "구조도", code },
  ]);
  await pinned.click();
  await expect.element(screen.getByRole("button", { name: "보고서에 고정" })).toBeVisible();
  expect(usePinnedVisualsStore.getState().items).toEqual([]);
});
