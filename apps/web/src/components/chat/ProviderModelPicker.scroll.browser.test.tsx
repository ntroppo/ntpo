import "../../index.css";

import { ProviderDriverKind, ProviderInstanceId } from "@ntpo/contracts";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { deriveProviderInstanceEntries } from "../../providerInstances";
import { ProviderModelPicker } from "./ProviderModelPicker";

const instanceId = ProviderInstanceId.make("codex");

it("scrolls a long model list with the wheel", async () => {
  const models = Array.from({ length: 60 }, (_, index) => ({
    slug: `model-${index}`,
    name: `Model ${index}`,
  }));
  await using _screen = await render(
    <ProviderModelPicker
      environmentId={null}
      activeInstanceId={instanceId}
      model="model-0"
      lockedProvider={null}
      instanceEntries={deriveProviderInstanceEntries([
        {
          instanceId,
          driver: ProviderDriverKind.make("codex"),
          enabled: true,
          installed: true,
          version: null,
          status: "ready",
          auth: { status: "authenticated" },
          checkedAt: "2026-01-01T00:00:00.000Z",
          models: [],
          slashCommands: [],
          skills: [],
        },
      ])}
      keybindings={[]}
      modelOptionsByInstance={new Map([[instanceId, models]])}
      triggerAriaLabel="Choose model"
      onInstanceModelChange={() => {}}
    />,
  );
  await page.getByRole("button", { name: "Choose model" }).click();
  await expect.element(page.getByRole("option").first()).toBeVisible();
  const list = document.querySelector<HTMLElement>("[data-slot=combobox-list] > div")!;
  expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);

  await userEvent.wheel(list, { delta: { y: 200 } });
  await expect.poll(() => list.scrollTop).toBeGreaterThan(0);
});
