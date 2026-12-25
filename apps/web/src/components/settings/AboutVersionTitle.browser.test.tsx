import "~/index.css";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { APP_VERSION } from "../../branding";
import { AnchoredToastProvider } from "../ui/toast";
import { AboutVersionTitle } from "./AboutVersionTitle";

it("copies the version without a notification", async () => {
  await using screen = await render(
    <AnchoredToastProvider>
      <AboutVersionTitle />
    </AnchoredToastProvider>,
  );
  using write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);

  await screen.getByRole("button", { name: `Copy version ${APP_VERSION}` }).click();

  expect(write).toHaveBeenCalledWith(APP_VERSION);
  await expect.element(page.getByText(/^Copied!?$/)).not.toBeInTheDocument();
});

it("uses a pointer cursor and shows copied feedback for the desktop version", async () => {
  const version = "0.1.4-preview.20261224.51585037545";
  await using screen = await render(
    <AnchoredToastProvider>
      <AboutVersionTitle version={version} />
    </AnchoredToastProvider>,
  );
  using write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);

  const toggle = screen.getByRole("button", { name: "App version" });
  expect(getComputedStyle(toggle.element()).cursor).toBe("pointer");
  await toggle.click();

  const copyButton = screen.getByRole("button", { name: `Copy version ${version}` });
  await expect.element(copyButton).toBeVisible();
  expect(getComputedStyle(copyButton.element()).cursor).toBe("pointer");
  await copyButton.click();

  expect(write).toHaveBeenCalledWith(version);
  await expect.element(copyButton).toHaveAttribute("data-copied", "true");
  await expect.element(screen.getByText("Copied")).toBeVisible();
});
