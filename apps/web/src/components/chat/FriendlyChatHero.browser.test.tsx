import "~/index.css";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { FriendlyChatHero } from "./FriendlyChatHero";

it("renders friendly Claude copy, connected server label, and populates starters without auto-sending", async () => {
  const onPickStarter = vi.fn();
  const onOpenTerminal = vi.fn();
  await using screen = await render(
    <FriendlyChatHero
      driver="claudeAgent"
      ko
      serverLabel="gpu-01"
      serverConnected
      onPickStarter={onPickStarter}
      onOpenTerminal={onOpenTerminal}
    />,
  );

  await expect.element(screen.getByRole("heading", { name: "Claude와 대화를 시작해 보세요" })).toBeVisible();
  await expect.element(screen.getByText("gpu-01")).toBeVisible();

  await screen.getByRole("button", { name: "최근 실행 로그를 표와 차트로 정리해 줘" }).click();
  expect(onPickStarter).toHaveBeenCalledExactlyOnceWith("최근 실행 로그를 표와 차트로 정리해 줘");

  await screen.getByRole("button", { name: "터미널" }).click();
  expect(onOpenTerminal).toHaveBeenCalledOnce();
});

it("renders Codex English copy cleanly", async () => {
  await using screen = await render(
    <FriendlyChatHero driver="codex" ko={false} serverLabel="lab-node" />,
  );

  await expect.element(screen.getByRole("heading", { name: "Start chatting with Codex" })).toBeVisible();
  await expect.element(screen.getByText("lab-node")).toBeVisible();
});
