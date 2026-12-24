import { RegistryContext } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import type { EnvironmentProject } from "@ntpo/client-runtime/state/models";
import { EnvironmentId, ProjectId } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { formatStudyLoadFailure, useHomeStudies } from "./useHomeStudies";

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
  return (
    <div>
      <span data-testid="loading">{String(result.loading)}</span>
      <span data-testid="failures">{result.failures}</span>
      <span data-testid="failed-envs">{result.failedEnvironmentIds.join(",")}</span>
      <span data-testid="entries">{result.entries.length}</span>
      <span data-testid="failed-details">
        {result.failedDetails.map((d) => `${d.environmentId}:${d.kind}:${d.detail}`).join("|")}
      </span>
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
  expect(screen.getByTestId("failed-details").element().textContent).toBe(
    "ssh-lab:unavailable:offline",
  );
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
  expect(screen.getByTestId("failed-details").element().textContent).toBe("");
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
    "일부 작업을 불러오지 못했어요 (SNU2 · 응답 시간 초과). 원격 ntpo 서버 상태를 확인해 주세요.",
  );

  const disconnected = formatStudyLoadFailure(
    [{ environmentId: env, kind: "unavailable", detail: "Connection closed" }],
    hosts,
    true,
  );
  expect(disconnected).toBe(
    "일부 작업을 불러오지 못했어요 (SNU2 · 원격 ntpo 서버 미연결). 원격 ntpo 서버 상태를 확인해 주세요.",
  );

  const raw = formatStudyLoadFailure(
    [{ environmentId: env, kind: "unavailable", detail: "SQLITE_BUSY" }],
    hosts,
    true,
  );
  expect(raw).toBe(
    "일부 작업을 불러오지 못했어요 (SNU2 · SQLITE_BUSY). 원격 ntpo 서버 상태를 확인해 주세요.",
  );
});
