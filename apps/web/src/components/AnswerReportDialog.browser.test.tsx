import "../index.css";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import { closeAnswerReport, openAnswerReport } from "../answerReport";
import { AnswerReportDialogHost } from "./AnswerReportDialog";
import { ToastProvider } from "./ui/toast";

function setup(opens: boolean) {
  closeAnswerReport();
  const openExternal = vi.fn(async (_url: string) => opens);
  const previous = window.desktopBridge;
  window.desktopBridge = { openExternal } as unknown as NonNullable<typeof previous>;
  return {
    openExternal,
    body: () => new URL(openExternal.mock.calls[0]?.[0] ?? "").searchParams.get("body"),
    subject: () => new URL(openExternal.mock.calls[0]?.[0] ?? "").searchParams.get("subject"),
    [Symbol.dispose]: () => {
      if (previous) window.desktopBridge = previous;
      else delete window.desktopBridge;
      closeAnswerReport();
    },
  };
}

const screenElement = (
  <ToastProvider>
    <AnswerReportDialogHost />
  </ToastProvider>
);

it("leaves the answer out of the mail unless the person includes it", async () => {
  using desktop = setup(true);
  await using screen = await render(screenElement);
  openAnswerReport({ text: "The private answer", model: "model-x" });
  const dialog = screen.getByRole("dialog", { name: "Report answer" });
  await userEvent.click(dialog.getByRole("radio", { name: "Not true" }));
  await userEvent.type(dialog.getByRole("textbox"), "The date is wrong");
  await userEvent.click(dialog.getByRole("button", { name: "Write mail" }));
  await expect.element(dialog).not.toBeInTheDocument();
  await vi.waitFor(() => expect(desktop.openExternal).toHaveBeenCalledOnce());
  expect(desktop.subject()).toBe("[ntpo] Report answer: Not true");
  expect(desktop.body()).toContain("The date is wrong");
  expect(desktop.body()).toContain("model-x");
  expect(desktop.body()).not.toContain("The private answer");
});

it("includes the answer when ticked and offers the text when no mail app opens", async () => {
  using desktop = setup(false);
  await using screen = await render(screenElement);
  openAnswerReport({ text: "The private answer", model: "model-x" });
  const dialog = screen.getByRole("dialog", { name: "Report answer" });
  await userEvent.click(dialog.getByRole("checkbox", { name: "Include this answer" }));
  await userEvent.click(dialog.getByRole("button", { name: "Write mail" }));
  await expect.element(screen.getByText("Could not open a mail app.")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Copy report" })).toBeVisible();
  expect(desktop.body()).toContain("The private answer");
});

it("does not offer to include an answer that only a terminal shows", async () => {
  using _desktop = setup(true);
  await using screen = await render(screenElement);
  openAnswerReport({ model: "model-x" });
  const dialog = screen.getByRole("dialog", { name: "Report answer" });
  await expect.element(dialog.getByRole("textbox")).toBeVisible();
  expect(dialog.getByRole("checkbox").query()).toBeNull();
});
