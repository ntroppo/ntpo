import { setNtpoRuntimeFeatureOverride } from "@ntpo/shared/ntpoFeatures";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { WorktreeCheckoutHealthNotice } from "./WorktreeCheckoutHealthNotice";

const command = "Add-MpPreference -ExclusionPath 'C:\\Users\\super\\.ntpo\\worktrees'";

const notice = () => (
  <WorktreeCheckoutHealthNotice
    health={{ defender: "scanning", worktreesDirectory: "C:\\Users\\super\\.ntpo\\worktrees" }}
    hostLabel="MINI"
  />
);

it("stays quiet about Defender unless the notice is turned on", async () => {
  await using screen = await render(notice());
  expect(screen.container.textContent).toBe("");
});

it("shows the command and the copy action without an extra click", async () => {
  setNtpoRuntimeFeatureOverride("defenderNotice", true);
  using _reset = {
    [Symbol.dispose]: () => setNtpoRuntimeFeatureOverride("defenderNotice", undefined),
  };
  await using _screen = await render(notice());
  const trigger = page.getByRole("button", { name: "Microsoft Defender scans new worktrees" });

  expect(trigger.query()).toBeNull();
  await expect.element(page.getByText(command)).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Copy command" })).toBeVisible();
});
