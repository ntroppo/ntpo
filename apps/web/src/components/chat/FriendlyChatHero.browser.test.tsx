import "~/index.css";
import { page, userEvent } from "vite-plus/test/browser";
import { expect, it, vi } from "vite-plus/test";
import { fakeTimers, render } from "../../../test/render";
import { FriendlyChatHero } from "./FriendlyChatHero";

it.each(["claudeAgent", "codex", null] as const)(
  "shows the ntpo logo and Korean greeting for driver %s",
  async (driver) => {
    using _hours = vi.spyOn(Date.prototype, "getHours").mockReturnValue(14);
    await using screen = await render(<FriendlyChatHero driver={driver} ko />);

    const logo = document.querySelector("[data-ntpo-dot-logo]");
    expect(logo).not.toBeNull();
    expect(logo?.getAttribute("aria-hidden")).toBe("true");
    await expect
      .element(screen.getByRole("heading", { name: "빠르게, 하지만 너무 빠르지 않게." }))
      .toBeVisible();
    expect(screen.getByRole("button").elements()).toHaveLength(0);
  },
);

it("shows the English afternoon greeting", async () => {
  using _hours = vi.spyOn(Date.prototype, "getHours").mockReturnValue(14);
  await using screen = await render(<FriendlyChatHero driver="codex" ko={false} />);

  await expect
    .element(screen.getByRole("heading", { name: "Fast, but not too fast." }))
    .toBeVisible();
  expect(screen.getByRole("button").elements()).toHaveLength(0);
});

it("greets for the current hour when the window regains focus", async () => {
  using hours = vi.spyOn(Date.prototype, "getHours").mockReturnValue(23);
  await using screen = await render(<FriendlyChatHero driver={null} ko />);
  await expect
    .element(screen.getByRole("heading", { name: "밤에는 한 박자 느리게 가요." }))
    .toBeVisible();

  hours.mockReturnValue(8);
  window.dispatchEvent(new Event("focus"));
  await expect
    .element(screen.getByRole("heading", { name: "새 아침이에요. 첫 박자를 맞춰 볼까요?" }))
    .toBeVisible();
});

it("changes the greeting on a screen that stays open past the hour", async () => {
  using _timers = fakeTimers({ now: new Date(2027, 0, 1, 11, 59, 30) });
  await using screen = await render(<FriendlyChatHero driver={null} ko />);
  const heading = screen.getByRole("heading");
  const morning = heading.element().textContent;

  vi.advanceTimersByTime(31_000);
  await vi.waitFor(() => expect(heading.element().textContent).not.toBe(morning));
});

it("moves the logo under the pointer and settles once the pointer leaves", async () => {
  await using screen = await render(<FriendlyChatHero driver={null} ko />);
  const logo = page.elementLocator(
    screen.container.querySelector<HTMLElement>("[data-ntpo-dot-logo]") ?? screen.container,
  );

  await logo.hover();
  await expect.element(logo).toHaveAttribute("data-moving");
  await userEvent.unhover(logo);
  await expect.element(logo).not.toHaveAttribute("data-moving");
});

it("keeps the logo still for people who asked for less motion", async () => {
  using _media = vi.spyOn(window, "matchMedia").mockImplementation((query) =>
    Object.assign(new EventTarget(), {
      matches: query.includes("reduce"),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
    }),
  );
  await using screen = await render(<FriendlyChatHero driver={null} ko />);
  const logo = page.elementLocator(
    screen.container.querySelector<HTMLElement>("[data-ntpo-dot-logo]") ?? screen.container,
  );

  await logo.hover();
  await expect.element(logo).not.toHaveAttribute("data-moving");
});

it("shows the project selector as the only control when passed", async () => {
  using _hours = vi.spyOn(Date.prototype, "getHours").mockReturnValue(14);
  await using screen = await render(
    <FriendlyChatHero driver="claudeAgent" ko>
      <button type="button">ntpo</button>
    </FriendlyChatHero>,
  );

  await expect
    .element(screen.getByRole("heading", { name: "빠르게, 하지만 너무 빠르지 않게." }))
    .toBeVisible();
  await expect.element(screen.getByRole("button", { name: "ntpo" })).toBeVisible();
  expect(screen.getByRole("button").elements()).toHaveLength(1);
});
