import "~/index.css";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { FriendlyChatHero } from "./FriendlyChatHero";

it.each(["claudeAgent", "codex", null] as const)(
  "shows the ntpo ASCII logo and Korean greeting for driver %s",
  async (driver) => {
    await using screen = await render(<FriendlyChatHero driver={driver} ko hour={14} />);

    const logo = document.querySelector("[data-ntpo-ascii-logo]");
    expect(logo).not.toBeNull();
    expect(logo?.getAttribute("aria-hidden")).toBe("true");
    await expect.element(screen.getByRole("heading", { name: "무엇을 해볼까요?" })).toBeVisible();
    expect(screen.getByRole("button").elements()).toHaveLength(0);
  },
);

it("shows the English afternoon greeting", async () => {
  await using screen = await render(<FriendlyChatHero driver="codex" ko={false} hour={14} />);

  await expect.element(screen.getByRole("heading", { name: "What can we work on?" })).toBeVisible();
  expect(screen.getByRole("button").elements()).toHaveLength(0);
});

it("shows the early-morning greeting and shifts ASCII lighting on hover", async () => {
  await using screen = await render(<FriendlyChatHero driver={null} ko hour={3} />);

  await expect
    .element(screen.getByRole("heading", { name: "이른 시간이네요. 무리하지 마세요." }))
    .toBeVisible();
  const stage = document.querySelector<HTMLElement>("[data-ntpo-ascii-logo-stage]")!;
  const before = stage.textContent;
  const rect = stage.getBoundingClientRect();
  await userEvent.hover(stage, {
    position: { x: Math.round(rect.width * 0.85), y: Math.round(rect.height * 0.2) },
  });
  expect(stage.textContent).not.toBe(before);
});

it("shows the project selector as the only control when passed", async () => {
  await using screen = await render(
    <FriendlyChatHero driver="claudeAgent" ko hour={14}>
      <button type="button">ntpo</button>
    </FriendlyChatHero>,
  );

  await expect.element(screen.getByRole("heading", { name: "무엇을 해볼까요?" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "ntpo" })).toBeVisible();
  expect(screen.getByRole("button").elements()).toHaveLength(1);
});
