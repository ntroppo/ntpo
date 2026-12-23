import { setNtpoRuntimeFeatureOverride } from "@ntpo/shared/ntpoFeatures";
import "~/index.css";
import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import { EnvironmentId } from "@ntpo/contracts";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { ResearchLiveBoard } from "../board/ResearchLiveBoard";
import { ResearchProvider } from "../context";
import {
  ALL_ALLOWED,
  createFakeResearch,
  ok,
  PROJECT_ID,
  THREAD_ID,
  threadContextFixture,
} from "../fixtures.testkit";
import { researchLocaleScope } from "../harness.testkit";
import { captureBoard, studyStateFixture } from "../shell/researchBoard.testkit";
import { StudyFlowPanel } from "./StudyFlowPanel";

function withBotEnabled() {
  setNtpoRuntimeFeatureOverride("inAppBot", true);
  return { [Symbol.dispose]: () => setNtpoRuntimeFeatureOverride("inAppBot", undefined) };
}

function fixture(board: boolean) {
  const threadRef = scopeThreadRef(
    EnvironmentId.make(board ? "board-team" : "setup-team"),
    THREAD_ID,
  );
  const fake = createFakeResearch({
    threadContext: () => ok(threadContextFixture()),
    workspaceStateGet: () => ok({ payloadJson: null, updatedAt: null }),
    studyStateGet: () =>
      ok(
        board
          ? { ...studyStateFixture(), study: null, questions: [], runs: [] }
          : {
              ...studyStateFixture(),
              journal: [{ entryId: "entry", kind: "note", text: "Private note", createdAt: 0 }],
            },
      ),
  });
  const props = { threadRef, projectId: PROJECT_ID };
  return {
    fake,
    ui: (
      <ResearchProvider calls={fake.calls} permissions={ALL_ALLOWED}>
        <div className="flex h-screen flex-col bg-background text-foreground">
          {board ? (
            <ResearchLiveBoard {...props} />
          ) : (
            <StudyFlowPanel {...props} threadId={THREAD_ID} />
          )}
        </div>
      </ResearchProvider>
    ),
  };
}

it("keeps team settings available on the very first draft and reads roles only on demand", async () => {
  using _bot = withBotEnabled();
  using _locale = researchLocaleScope("ko");
  await page.viewport(612, 626);
  const { fake, ui } = fixture(true);
  await using screen = await render(ui);
  const question = screen.getByRole("textbox", { name: "처음 질문" });
  await question.fill("반복 횟수를 줄이면 실행 시간이 짧아질까?");
  await screen.getByRole("button", { name: "연구 도구 더보기" }).click();
  await captureBoard("team-menu");
  expect(page.getByRole("menuitem", { name: "연구팀" }).query()).toBeNull();
  await page.getByRole("menuitem", { name: "연구 설정" }).click();
  const team = page.getByRole("button", { name: "연구팀", exact: true });
  const field = page.getByRole("textbox", { name: "역할 이름" });
  const reads = () =>
    fake.inputsOf("workspaceStateGet").filter((input) => input.kind === "study_team");
  await expect.element(team).toHaveAttribute("aria-expanded", "false");
  expect(reads()).toHaveLength(0);
  await captureBoard("team-settings");
  await team.click();
  await expect.element(page.getByRole("combobox", { name: "담당 봇 · 연구 설계" })).toBeVisible();
  expect(page.getByRole("combobox", { name: /담당 봇/ }).all()).toHaveLength(3);
  expect(field.query()).toBeNull();
  await captureBoard("team-open");
  await page.viewport(360, 760);
  const dialog = page.getByRole("dialog");
  expect(dialog.element().scrollWidth).toBeLessThanOrEqual(dialog.element().clientWidth);
  await captureBoard("team-narrow");
  await dialog.getByText("역할 및 공유 상세", { exact: true }).click();
  await field.fill("통계 담당");
  await team.click();
  await expect.element(team).toHaveAttribute("aria-expanded", "false");
  await team.click();
  await expect.element(field).toHaveValue("통계 담당");
  expect(reads()).toHaveLength(1);
  await userEvent.keyboard("{Escape}");
  await expect.element(question).toHaveValue("반복 횟수를 줄이면 실행 시간이 짧아질까?");
  expect(
    fake.inputsOf("workspaceStateSet").filter((input) => input.kind === "study_team"),
  ).toHaveLength(0);
  expect(fake.inputsOf("studyConfigure")).toHaveLength(0);
});

it("nests the team in standalone settings and keeps private records opt-in", async () => {
  using _bot = withBotEnabled();
  using _locale = researchLocaleScope("en");
  const { fake, ui } = fixture(false);
  await using screen = await render(ui);
  const team = screen.getByRole("button", { name: "Team", exact: true });
  await expect.element(screen.getByRole("button", { name: "Files & snapshots" })).toBeVisible();
  expect(team.query()).toBeNull();
  await screen.getByRole("button", { name: "Study settings" }).click();
  await team.click();
  const note = screen.getByRole("checkbox", { name: "Private note" });
  expect(note.query()).toBeNull();
  await screen.getByText("Role and sharing details", { exact: true }).click();
  await expect.element(note).not.toBeChecked();
  await note.click();
  await team.click();
  await team.click();
  await expect.element(note).toBeChecked();
  expect(
    fake.inputsOf("workspaceStateSet").filter((input) => input.kind === "study_team"),
  ).toHaveLength(0);
});
