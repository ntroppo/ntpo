import "~/index.css";
import { buildFleet } from "@ntpo/client-runtime/state/fleet";
import { EnvironmentId, ThreadId } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";

import { researchLocaleScope } from "~/research/harness.testkit";
import { studyStateFixture } from "~/research/shell/researchBoard.testkit";
import { render } from "../../../test/render";
import { FleetGraphPanel } from "./FleetGraphPanel";
import type { FleetTopologyServer } from "./fleetTopologyModel";

const state = vi.hoisted(() => ({
  topology: { servers: [] as unknown[], studies: [] as unknown[] },
  openStudy: vi.fn(async (_study: unknown) => true),
}));
vi.mock("./useFleetTopology", () => ({ useFleetTopology: () => state.topology }));
vi.mock("~/research/home/useOpenStudy", () => ({ useOpenStudy: () => state.openStudy }));

const lab = EnvironmentId.make("lab");
const server: FleetTopologyServer = {
  id: "lab",
  label: "lab",
  isLocal: false,
  environmentId: lab,
  sshAlias: null,
  connectionState: "connected",
  activeGpuCount: 0,
  totalGpuCount: 0,
  gpuLanes: [],
  workItems: [
    {
      id: "thread",
      title: "ablation",
      phase: "waiting",
      kind: "agent",
      threadId: ThreadId.make("thread-1"),
      environmentId: lab,
    },
    { id: "run", title: "warmup", phase: "experiment", kind: "experiment", studyId: "study_1" },
  ],
  phaseCounts: { waiting: 1, experiment: 1, iterating: 0, reporting: 0 },
  isIdle: false,
};

function setup() {
  state.openStudy.mockReset().mockResolvedValue(true);
  const study = { state: studyStateFixture() };
  state.topology = { servers: [server], studies: [study] };
  const snapshot = buildFleet({
    primaryEnvironmentId: lab,
    environments: [{ environmentId: lab, label: "lab", sshAliases: [] }],
    shells: [],
    remote: [],
  });
  const ui = (
    <FleetGraphPanel
      snapshot={snapshot}
      graph={snapshot}
      connections={new Map()}
      currentMachineId={null}
      loading={false}
      sshHosts={null}
      demo={false}
      selected="lab"
      onSelect={() => {}}
      onAddSsh={undefined}
    />
  );
  return { ui, study };
}

it("goes to the thread that waits for an answer", async () => {
  using _locale = researchLocaleScope("ko");
  await using screen = await render(setup().ui);
  await screen.getByRole("button", { name: "ablation 답변 대기" }).click();
  await screen.getByRole("button", { name: "답변 확인" }).click();
  await vi.waitFor(() => expect(screen.router?.state.location.pathname).toBe("/lab/thread-1"));
});

it("opens the study of a run, and says when it could not", async () => {
  using _locale = researchLocaleScope("ko");
  const { ui, study } = setup();
  state.openStudy.mockResolvedValueOnce(false);
  await using screen = await render(ui);
  await screen.getByRole("button", { name: "warmup 실험 중" }).click();
  const open = screen.getByRole("button", { name: "연구 열기" });
  await open.click();
  const failure = screen.getByText("연구를 열지 못했어요. 프로젝트 연결을 확인해 주세요.");
  await expect.element(failure).toBeVisible();
  await open.click();
  await expect.element(failure).not.toBeInTheDocument();
  expect(state.openStudy).toHaveBeenLastCalledWith(study);
});
