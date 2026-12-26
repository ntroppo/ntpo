import "~/index.css";

import { scopedThreadKey, scopeThreadRef } from "@ntpo/client-runtime/environment";
import { EnvironmentId, type ScopedThreadRef, ThreadId } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { researchLocaleScope } from "~/research/harness.testkit";
import { usePinnedVisualsStore } from "~/research/study/pinnedVisualsStore";
import { useRightPanelStore } from "~/rightPanelStore";
import { render } from "../../../test/render";
import { ToastProvider } from "../ui/toast";
import { PinVisualButton } from "./PinVisualButton";

function setup(locale: "ko" | "en") {
  const cleanup = new DisposableStack();
  cleanup.use(researchLocaleScope(locale));
  usePinnedVisualsStore.getState().clearPinnedVisuals();
  cleanup.defer(() => usePinnedVisualsStore.getState().clearPinnedVisuals());
  return cleanup;
}

const pinButton = (threadRef?: ScopedThreadRef) => (
  <ToastProvider>
    <PinVisualButton
      kind="chart"
      title="Batch size"
      context={{ code: "{}", language: "ntpo-chart", threadRef }}
    />
  </ToastProvider>
);

it("links the pin toast to the report beside the chat it was pinned from", async () => {
  using _state = setup("ko");
  const threadRef = scopeThreadRef(EnvironmentId.make("pin-env"), ThreadId.make("pin-thread"));
  const panel = () => useRightPanelStore.getState().byThreadKey[scopedThreadKey(threadRef)];
  await using screen = await render(pinButton(threadRef), { router: "/elsewhere" });

  await screen.getByRole("button", { name: "보고서에 고정" }).click();
  await expect.element(page.getByText("보고서에 고정했어요")).toBeVisible();
  expect(panel()?.isOpen ?? false).toBe(false);

  await page.getByRole("button", { name: "보고서에서 보기" }).click();
  await vi.waitFor(() =>
    expect(screen.router?.state.location.pathname).toBe("/pin-env/pin-thread"),
  );
  expect(panel()).toMatchObject({ isOpen: true, activeSurfaceId: "research" });
});

it("stays quiet when a visual is unpinned", async () => {
  using _state = setup("en");
  usePinnedVisualsStore
    .getState()
    .pinVisual({ kind: "chart", title: "Batch size", code: "{}", language: "ntpo-chart" });
  await using screen = await render(pinButton());
  await screen.getByRole("button", { name: "Pinned" }).click();
  await expect.element(screen.getByRole("button", { name: "Pin to report" })).toBeVisible();
  await expect.element(page.getByText("Pinned to report")).not.toBeInTheDocument();
});

it("confirms the pin without a link when no router is mounted", async () => {
  using _state = setup("en");
  const threadRef = scopeThreadRef(EnvironmentId.make("pin-env"), ThreadId.make("no-router"));
  // ToastProvider reads the route, so the queued toast is shown by a second, routed tree.
  await using screen = await render(
    <PinVisualButton
      kind="chart"
      title="Batch size"
      context={{ code: "{}", language: "ntpo-chart", threadRef }}
    />,
    { router: false },
  );
  await screen.getByRole("button", { name: "Pin to report" }).click();
  await expect.element(screen.getByRole("button", { name: "Pinned" })).toBeVisible();

  await using _toasts = await render(<ToastProvider>{null}</ToastProvider>);
  await expect.element(page.getByText("Pinned to report")).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "View in report" }))
    .not.toBeInTheDocument();
});
