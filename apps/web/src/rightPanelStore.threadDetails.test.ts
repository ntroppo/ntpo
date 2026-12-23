import { scopeThreadRef, scopedThreadKey } from "@ntpo/client-runtime/environment";
import { type EnvironmentId, ThreadId } from "@ntpo/contracts";
import { beforeEach, expect, it } from "vite-plus/test";

import { selectThreadPanelVisibility, useRightPanelStore } from "./rightPanelStore";

const refA = scopeThreadRef("env-1" as EnvironmentId, ThreadId.make("thread-A"));

beforeEach(() => {
  useRightPanelStore.setState({ byThreadKey: {}, threadPanelVisibilityByThreadKey: {} });
});

it("keeps the thread details card closed until the person opens it, then remembers that", () => {
  const visibility = () =>
    selectThreadPanelVisibility(
      useRightPanelStore.getState().threadPanelVisibilityByThreadKey,
      refA,
    );
  expect(visibility()).toEqual({ inlineOpen: false, popoverOpen: false });
  useRightPanelStore.getState().toggleThreadPanel(refA, "inline");
  expect(visibility()).toEqual({ inlineOpen: true, popoverOpen: false });
  expect(
    useRightPanelStore.persist.getOptions().partialize?.(useRightPanelStore.getState()),
  ).toMatchObject({
    threadPanelVisibilityByThreadKey: {
      [scopedThreadKey(refA)]: { inlineOpen: true, popoverOpen: false },
    },
  });
  useRightPanelStore.getState().toggleThreadPanel(refA, "inline");
  expect(useRightPanelStore.getState().threadPanelVisibilityByThreadKey).toEqual({});
});
