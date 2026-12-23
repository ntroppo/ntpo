import "~/index.css";
import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import { EnvironmentId, type ResearchStudyRun } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import {
  createFakeResearch,
  deferred,
  ok,
  PROJECT_ID,
  THREAD_ID,
  threadContextFixture,
} from "../fixtures.testkit";
import { ResearchHarness, researchLocaleScope } from "../harness.testkit";
import { liveStudyFixture, runningStudyStateFixture } from "../shell/researchBoard.testkit";
import { LiveRunMonitor } from "./LiveRunMonitor";
import { ResearchLiveBoard } from "./ResearchLiveBoard";

it("requests a stop only once after confirmation and restores focus on dismissal", async () => {
  using _locale = researchLocaleScope("ko");
  let state = liveStudyFixture(runningStudyStateFixture());
  const run = state.runs[0]!;
  const stopped = deferred<ResearchStudyRun>();
  const fake = createFakeResearch({
    threadContext: () => ok(threadContextFixture()),
    workspaceStateGet: () => ok({ payloadJson: null, updatedAt: null }),
    studyStateGet: () => ok(state),
    studyTick: () => ok(state),
    studyRunCancel: async () => ok(await stopped.promise),
  });
  const threadRef = scopeThreadRef(EnvironmentId.make("stop-confirm"), THREAD_ID);
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <ResearchLiveBoard threadRef={threadRef} projectId={PROJECT_ID} />
    </ResearchHarness>,
  );
  const stop = screen.getByRole("button", { name: "실행 중지 요청" });
  const dialog = page.getByRole("alertdialog", { name: "중지할까요?" });
  const cancel = dialog.getByRole("button", { name: "취소" });
  await stop.click();
  expect(fake.inputsOf("studyRunCancel")).toHaveLength(0);
  await expect.element(cancel).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(stop).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await cancel.click();
  await expect.element(stop).toHaveFocus();
  expect(fake.inputsOf("studyRunCancel")).toHaveLength(0);
  await stop.click();
  const confirm = dialog.getByRole("button", { name: "중지 요청" }).element();
  if (!(confirm instanceof HTMLButtonElement)) throw new Error("Missing stop confirmation button");
  await act(async () => {
    confirm.click();
    confirm.click();
  });
  await expect.element(dialog).not.toBeInTheDocument();
  expect(stop.query()).toBeNull();
  expect(fake.inputsOf("studyRunCancel")).toEqual([{ projectId: PROJECT_ID, runId: run.runId }]);
  const pending = { ...run, status: "cancel_requested" as const };
  state = { ...state, runs: [pending] };
  stopped.resolve(pending);
  await expect.element(screen.getByRole("status")).toHaveTextContent("중지 요청됨 · 확인 대기");
  expect(stop.query()).toBeNull();
});

it("discards a pending confirmation when the run changes or ends", async () => {
  using _locale = researchLocaleScope("en");
  const run = liveStudyFixture(runningStudyStateFixture()).runs[0]!;
  const cancel = vi.fn();
  const monitor = (current: ResearchStudyRun) => (
    <LiveRunMonitor
      run={current}
      machine="compute-lab"
      metric="latency"
      unit="ms"
      direction="lower_is_better"
      hasFollowUp={false}
      onCancel={cancel}
    />
  );
  await using screen = await render(monitor(run));
  const trigger = screen.getByRole("button", { name: "Request stop" });
  const dialog = page.getByRole("alertdialog");
  await trigger.click();
  await expect.element(dialog.getByText(/compute-lab/)).toBeVisible();
  const next = { ...run, runId: "run_2" };
  await screen.rerender(monitor(next));
  await expect.element(dialog).not.toBeInTheDocument();
  await trigger.click();
  await expect.element(dialog).toBeVisible();
  await screen.rerender(monitor({ ...next, status: "completed" }));
  await expect.element(dialog).not.toBeInTheDocument();
  expect(trigger.query()).toBeNull();
  expect(cancel).not.toHaveBeenCalled();
});
