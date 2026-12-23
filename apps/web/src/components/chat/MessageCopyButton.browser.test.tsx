import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { AnchoredToastProvider } from "../ui/toast";
import { MessageCopyButton } from "./MessageCopyButton";

it("explains a denied clipboard write and lets the same message be copied again", async () => {
  await using screen = await render(
    <AnchoredToastProvider timeout={0}>
      <MessageCopyButton text="A message to copy" />
    </AnchoredToastProvider>,
  );
  using _write = vi
    .spyOn(navigator.clipboard, "writeText")
    .mockRejectedValueOnce(new DOMException("Clipboard access denied", "NotAllowedError"))
    .mockResolvedValue(undefined);
  using _fallback = vi.spyOn(document, "execCommand").mockReturnValue(false);
  using _console = vi.spyOn(console, "error").mockImplementation(() => undefined);

  const copy = screen.getByRole("button", { name: "Copy message" });
  await copy.click();

  await expect.element(page.getByText("Failed to copy text to the clipboard.")).toBeVisible();
  await expect.element(copy).toBeEnabled();
  await page.getByRole("button", { name: "Dismiss notification" }).click();
  await copy.click();

  await expect.element(page.getByText("Copied!", { exact: true })).not.toBeInTheDocument();
  await expect.element(copy).toBeDisabled();
  expect(_write).toHaveBeenLastCalledWith("A message to copy");
});

it("keeps the copy button busy until the clipboard confirms the write", async () => {
  const transfer = Promise.withResolvers<void>();
  using write = vi.spyOn(navigator.clipboard, "writeText").mockReturnValueOnce(transfer.promise);
  await using screen = await render(
    <AnchoredToastProvider timeout={0}>
      <MessageCopyButton text="Result" />
    </AnchoredToastProvider>,
  );
  const copy = screen.getByRole("button", { name: "Copy message" });
  const width = copy.element().getBoundingClientRect().width;
  await copy.click();
  await expect.element(copy).toHaveAttribute("aria-busy", "true");
  await expect.element(copy).toBeDisabled();
  expect(copy.element().getBoundingClientRect().width).toBe(width);
  expect(write).toHaveBeenCalledTimes(1);
  transfer.resolve();
  await expect.element(copy).toHaveAttribute("aria-busy", "false");
  await expect.element(copy).toBeDisabled();
  expect(copy.element().getBoundingClientRect().width).toBe(width);
});
