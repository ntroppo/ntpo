import { RegistryContext } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import type { EnvironmentProject } from "@ntpo/client-runtime/state/models";
import { EnvironmentId, ProjectId } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { act, fakeTimers, render } from "../../../test/render";
import { formatStudyLoadFailure, useHomeStudies, type StudyLoadFailure } from "./useHomeStudies";

const readMock = vi.hoisted(() => vi.fn());
vi.mock("../environmentClient", () => ({
  environmentResearchClient: () => ({
    studyStateGet: readMock,
  }),
}));

function makeProject(env: string, id: string): EnvironmentProject {
  return {
    id: ProjectId.make(id),
    environmentId: EnvironmentId.make(env),
    title: `${env}-${id}`,
    workspaceRoot: `/work/${id}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    scripts: [],
  } as unknown as EnvironmentProject;
}

function Probe({ projects }: { projects: ReadonlyArray<EnvironmentProject> }) {
  const result = useHomeStudies(projects);
  const { retry } = result;
  const details = (items: ReadonlyArray<StudyLoadFailure>) =>
    items.map((d) => `${d.environmentId}:${d.kind}:${d.detail}`).join("|");
  return (
    <div>
      <span data-testid="loading">{String(result.loading)}</span>
      <span data-testid="failures">{result.failures}</span>
      <span data-testid="failed-envs">{result.failedEnvironmentIds.join(",")}</span>
      <span data-testid="entries">{result.entries.length}</span>
      <span data-testid="warnings">{details(result.warnings)}</span>
      <span data-testid="retry">
        {retry &&
          `${retry.attempt} ${retry.at === null ? "running" : "waiting"} ${details(retry.failures)}`}
      </span>
      <button type="button" onClick={result.retryNow}>
        now
      </button>
    </div>
  );
}

it("tracks failing environment IDs and does not refetch when projects array identity changes", async () => {
  readMock.mockReset().mockImplementation(async ({ projectId }: { projectId: ProjectId }) => {
    if (projectId === ProjectId.make("p-remote")) {
      return { ok: false, failure: { kind: "unavailable", message: "offline" } };
    }
    return {
      ok: true,
      value: {
        study: { studyId: "s-local", projectId, hypothesis: "Local study", status: "idle" },
        questions: [],
        runs: [],
      },
    };
  });
  const registry = AtomRegistry.make();
  const initial = [makeProject("local", "p-local"), makeProject("ssh-lab", "p-remote")];
  await using screen = await render(
    <RegistryContext value={registry}>
      <Probe projects={initial} />
    </RegistryContext>,
    { router: false },
  );
  await expect.element(screen.getByTestId("loading")).toHaveTextContent("false");
  expect(screen.getByTestId("entries").element().textContent).toBe("1");
  expect(screen.getByTestId("failures").element().textContent).toBe("1");
  expect(screen.getByTestId("failed-envs").element().textContent).toBe("ssh-lab");
  expect(screen.getByTestId("retry").element().textContent).toBe(
    "1 waiting ssh-lab:unavailable:offline",
  );
  expect(screen.getByTestId("warnings").element().textContent).toBe("");
  expect(readMock).toHaveBeenCalledTimes(2);

  // New array identity with identical active project keys must NOT re-trigger reads.
  const recreated = [makeProject("ssh-lab", "p-remote"), makeProject("local", "p-local")];
  await screen.rerender(
    <RegistryContext value={registry}>
      <Probe projects={recreated} />
    </RegistryContext>,
  );
  await expect.element(screen.getByTestId("loading")).toHaveTextContent("false");
  expect(readMock).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId("failed-envs").element().textContent).toBe("ssh-lab");
});

it("ignores interrupted reads instead of counting them as host failures", async () => {
  readMock.mockReset().mockResolvedValue({ ok: false, failure: { kind: "interrupted" } });
  const registry = AtomRegistry.make();
  await using screen = await render(
    <RegistryContext value={registry}>
      <Probe projects={[makeProject("ssh-lab", "p-remote")]} />
    </RegistryContext>,
    { router: false },
  );
  await expect.element(screen.getByTestId("loading")).toHaveTextContent("false");
  expect(screen.getByTestId("failures").element().textContent).toBe("0");
  expect(screen.getByTestId("retry").element().textContent).toBe("");
});

const loaded = { ok: true, value: { study: null, questions: [], runs: [] } };
const offline = { ok: false, failure: { kind: "unavailable", message: "offline" } };

/** Mounts with no projects, so the fake clock owns every read and retry timer. */
async function mountProbe(projects: ReadonlyArray<EnvironmentProject>) {
  const registry = AtomRegistry.make();
  const view = (list: ReadonlyArray<EnvironmentProject>) => (
    <RegistryContext value={registry}>
      <Probe projects={list} />
    </RegistryContext>
  );
  await using stack = new AsyncDisposableStack();
  // The probe only exercises the read and timer lifecycle.
  const screen = stack.use(await render(view([]), { router: false }));
  stack.use(fakeTimers());
  const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const text = (id: string) => screen.getByTestId(id).element().textContent;
  await screen.rerender(view(projects));
  await tick(0);
  const owned = stack.move();
  return {
    tick,
    text,
    retryNow: () =>
      act(async () => {
        (screen.getByRole("button", { name: "now" }).element() as HTMLElement).click();
        await vi.advanceTimersByTimeAsync(0);
      }),
    [Symbol.asyncDispose]: () => owned.disposeAsync(),
  };
}
const readIds = () => readMock.mock.calls.map(([input]) => input.projectId);

it("retries only the failed project after 2, 5, 15 and 30 seconds, then warns", async () => {
  readMock
    .mockReset()
    .mockImplementation(async ({ projectId }) => (projectId === "p-remote" ? offline : loaded));
  await using probe = await mountProbe([
    makeProject("local", "p-local"),
    makeProject("ssh-lab", "p-remote"),
  ]);
  const failure = "ssh-lab:unavailable:offline";
  expect(probe.text("retry")).toBe(`1 waiting ${failure}`);
  for (const [index, delay] of [2_000, 5_000, 15_000].entries()) {
    await probe.tick(delay - 1);
    expect(probe.text("retry")).toBe(`${index + 1} waiting ${failure}`);
    await probe.tick(1);
    expect(probe.text("retry")).toBe(`${index + 2} waiting ${failure}`);
    expect(probe.text("warnings")).toBe("");
  }
  await probe.tick(30_000);
  expect(probe.text("retry")).toBe("");
  expect(probe.text("warnings")).toBe(failure);
  expect(readIds().filter((id) => id === "p-remote")).toHaveLength(5);
  expect(readIds().filter((id) => id === "p-local")).toHaveLength(1);
});

it("shows a running attempt after an early retry and clears once the device answers", async () => {
  readMock.mockReset().mockResolvedValueOnce(offline);
  const answer = Promise.withResolvers<typeof loaded>();
  readMock.mockReturnValueOnce(answer.promise);
  await using probe = await mountProbe([makeProject("ssh-lab", "p-remote")]);
  await probe.retryNow();
  expect(probe.text("retry")).toBe("1 running ssh-lab:unavailable:offline");
  answer.resolve(loaded);
  await probe.tick(0);
  expect(probe.text("retry")).toBe("");
  expect(probe.text("failures")).toBe("0");
  await probe.tick(2_000);
  expect(readMock).toHaveBeenCalledTimes(2);
});

it("warns at once about failures that a retry cannot fix", async () => {
  readMock
    .mockReset()
    .mockResolvedValue({ ok: false, failure: { kind: "authorization", message: "Denied" } });
  await using probe = await mountProbe([makeProject("ssh-lab", "p-remote")]);
  expect(probe.text("retry")).toBe("");
  expect(probe.text("warnings")).toBe("ssh-lab:authorization:Denied");
  await probe.tick(50_000);
  expect(readMock).toHaveBeenCalledTimes(1);
});

it("formats distinct honest failure messages without blaming connection for session/version errors", () => {
  const env = EnvironmentId.make("snu-env");
  const hosts = new Map([[env, "SNU2"]]);

  const notFound = formatStudyLoadFailure(
    [{ environmentId: env, kind: "not_found", detail: "Study unavailable." }],
    hosts,
    true,
  );
  expect(notFound).toBe("일부 연구를 불러오지 못했어요 (SNU2 · 현재 세션에서 접근 불가).");
  expect(notFound).not.toContain("연결 상태");

  const auth = formatStudyLoadFailure(
    [{ environmentId: env, kind: "authorization", detail: "Denied" }],
    hosts,
    true,
  );
  expect(auth).toBe("일부 연구를 불러오지 못했어요 (SNU2 · 읽기 권한 없음).");

  const mismatch = formatStudyLoadFailure(
    [{ environmentId: env, kind: "unavailable", detail: "Unknown method research.studyStateGet" }],
    hosts,
    true,
  );
  expect(mismatch).toBe("일부 연구를 불러오지 못했어요 (SNU2 · 원격 서버 버전 불일치).");

  const timeout = formatStudyLoadFailure(
    [{ environmentId: env, kind: "timeout", detail: "Timed out" }],
    hosts,
    true,
  );
  expect(timeout).toBe(
    "일부 작업을 불러오지 못했어요 (SNU2 · 응답 시간 초과). 1분마다 다시 확인해요.",
  );

  const disconnected = formatStudyLoadFailure(
    [{ environmentId: env, kind: "unavailable", detail: "Connection closed" }],
    hosts,
    true,
  );
  expect(disconnected).toBe(
    "일부 작업을 불러오지 못했어요 (SNU2 · 원격 ntpo 서버 미연결). 1분마다 다시 확인해요.",
  );

  const raw = formatStudyLoadFailure(
    [{ environmentId: env, kind: "unavailable", detail: "SQLITE_BUSY" }],
    hosts,
    true,
  );
  expect(raw).toBe("일부 작업을 불러오지 못했어요 (SNU2 · SQLITE_BUSY). 1분마다 다시 확인해요.");
});
