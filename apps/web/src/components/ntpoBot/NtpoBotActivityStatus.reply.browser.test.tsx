import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import type { NtpoBotRow } from "@ntpo/client-runtime/ntpoBot";

vi.mock("./useNtpoBotFace", async (original) => ({
  ...(await original<typeof import("./useNtpoBotFace")>()),
  useNtpoBotReading: (since: string | null) => since !== null,
}));
import { NtpoBotActivityStatus } from "./NtpoBotActivityStatus";
import { NtpoBotReplyStatus } from "./NtpoBotReplyStatus";
import { NtpoBotActivityContext } from "./NtpoBotTimeline";

const row: Extract<NtpoBotRow, { kind: "bot" }> = {
  kind: "bot",
  id: "reply",
  text: "Done",
  createdAt: "2026-10-12T09:40:00Z",
  tone: "reply",
  proactive: false,
  replyTo: null,
  options: [],
  firstInGroup: true,
  groupPosition: "single",
};
const announcement = { sequence: 1, row };
const view = (work: boolean, reply = false, reading = false, sends = 0) => (
  <NtpoBotActivityContext value={work ? { state: "working", text: "Tool step" } : null}>
    <NtpoBotActivityStatus replyingSince={reading ? "now" : null} />
    <NtpoBotReplyStatus announcement={reply ? announcement : null} sends={sends} />
  </NtpoBotActivityContext>
);

it("keeps the reply unchanged across activity transitions", async () => {
  await using screen = await render(view(true));
  const reply = screen.container.querySelector<HTMLElement>("[data-ntpo-bot-reply-status]");
  await screen.rerender(view(true, true));
  await expect.element(reply).toHaveTextContent("ntpo bot replied.");
  await screen.rerender(view(false, true));
  await expect.element(reply).toHaveTextContent("ntpo bot replied.");
  await screen.rerender(view(true, true));
  await expect.element(reply).toHaveTextContent("ntpo bot replied.");
});

it("clears the reply on a send this chat accepted, and not on the reading signal", async () => {
  await using screen = await render(view(true));
  const reply = screen.container.querySelector<HTMLElement>("[data-ntpo-bot-reply-status]");
  await screen.rerender(view(true, true));
  await screen.rerender(view(true, true, true));
  await expect.element(reply).toHaveTextContent("ntpo bot replied.");
  await screen.rerender(view(true, true, true, 1));
  await expect.element(reply).toHaveTextContent("");
});
