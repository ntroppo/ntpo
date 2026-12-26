import "~/index.css";
import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import { FriendlyChatHero } from "./FriendlyChatHero";

it.each(["claudeAgent", "codex", null] as const)(
  "shows only the Korean heading for driver %s",
  async (driver) => {
    await using screen = await render(<FriendlyChatHero driver={driver} ko />);

    await expect.element(screen.getByRole("heading", { name: "무엇을 해볼까요?" })).toBeVisible();
    await expect
      .element(screen.getByRole("group", { name: "추천 시작 질문" }))
      .not.toBeInTheDocument();
    await expect.element(screen.getByRole("button", { name: "터미널" })).not.toBeInTheDocument();
    expect(screen.getByRole("button").elements()).toHaveLength(0);
  },
);

it("shows only the English heading", async () => {
  await using screen = await render(<FriendlyChatHero driver="codex" ko={false} />);

  await expect.element(screen.getByRole("heading", { name: "What can we work on?" })).toBeVisible();
  await expect
    .element(screen.getByRole("group", { name: "Suggested starters" }))
    .not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "Terminal" })).not.toBeInTheDocument();
  expect(screen.getByRole("button").elements()).toHaveLength(0);
});

it("shows the project selector as the only control when passed", async () => {
  await using screen = await render(
    <FriendlyChatHero driver="claudeAgent" ko>
      <button type="button">ntpo</button>
    </FriendlyChatHero>,
  );

  await expect.element(screen.getByRole("heading", { name: "무엇을 해볼까요?" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "ntpo" })).toBeVisible();
  expect(screen.getByRole("button").elements()).toHaveLength(1);
});
