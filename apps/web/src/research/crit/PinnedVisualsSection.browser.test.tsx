import "~/index.css";

import { expect, it } from "vite-plus/test";

import { getResearchLocale, setResearchLocale } from "~/research/i18n";
import { render } from "../../../test/render";
import { usePinnedVisualsStore } from "../study/pinnedVisualsStore";
import { PinnedVisualsSection } from "./PinnedVisualsSection";

function setup() {
  const locale = getResearchLocale();
  setResearchLocale("ko");
  usePinnedVisualsStore.getState().clearPinnedVisuals();
  return {
    [Symbol.dispose]() {
      usePinnedVisualsStore.getState().clearPinnedVisuals();
      setResearchLocale(locale);
    },
  };
}

const chartCode = JSON.stringify({
  type: "bar",
  title: "지연 시간",
  unit: "ms",
  items: [{ label: "기존", value: 120 }],
  actions: [{ label: "다시 측정", prompt: "다시 측정해 주세요" }],
});

it("renders nothing until something is pinned", async () => {
  using _state = setup();
  await using screen = await render(<PinnedVisualsSection />);
  expect(screen.container.textContent).toBe("");
});

it("shows pinned charts and sanitized diagrams and removes one when unpinned", async () => {
  using _state = setup();
  const store = usePinnedVisualsStore.getState();
  store.pinVisual({ kind: "chart", title: "지연 시간", code: chartCode, language: "ntpo-chart" });
  store.pinVisual({
    kind: "svg",
    title: "구조도",
    code: `<svg viewBox="0 0 100 40"><script>alert(1)</script><text x="5" y="20">Client</text></svg>`,
    language: "ntpo-svg",
  });
  await using screen = await render(<PinnedVisualsSection />);

  await expect
    .element(screen.getByRole("heading", { name: "대화에서 고정한 시각화" }))
    .toBeVisible();
  await expect.element(screen.getByText("120ms")).toBeVisible();
  await expect.element(screen.getByText("Client")).toBeVisible();
  expect(screen.container.querySelector("script")).toBeNull();
  await expect.element(screen.getByRole("button", { name: "SVG 저장: 구조도" })).toBeVisible();
  // Follow-up actions stay with the chat; a report has no composer to fill.
  await expect.element(screen.getByRole("button", { name: "다시 측정" })).not.toBeInTheDocument();

  await screen.getByRole("button", { name: "고정 해제: 지연 시간" }).click();
  await expect.element(screen.getByText("120ms")).not.toBeInTheDocument();
  await expect.element(screen.getByText("Client")).toBeVisible();
});

it("leaves out visuals pinned from another project", async () => {
  using _state = setup();
  const store = usePinnedVisualsStore.getState();
  const svg = (text: string) => `<svg viewBox="0 0 90 40"><text x="5" y="20">${text}</text></svg>`;
  for (const projectKey of ["mine", "other"]) {
    store.pinVisual({
      kind: "svg",
      title: projectKey,
      code: svg(projectKey),
      language: "svg",
      projectKey,
    });
  }
  await using screen = await render(<PinnedVisualsSection projectKey="mine" />);
  await expect.element(screen.getByRole("heading", { name: "mine" })).toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "other" })).not.toBeInTheDocument();
});

it("keeps a pin that no longer parses removable", async () => {
  using _state = setup();
  usePinnedVisualsStore
    .getState()
    .pinVisual({ kind: "chart", title: "깨진 차트", code: "{broken", language: "chart" });
  await using screen = await render(<PinnedVisualsSection />);
  await expect.element(screen.getByText("이 시각화를 표시할 수 없어요.")).toBeVisible();
  await screen.getByRole("button", { name: "고정 해제: 깨진 차트" }).click();
  await expect.element(screen.getByText("깨진 차트")).not.toBeInTheDocument();
});
