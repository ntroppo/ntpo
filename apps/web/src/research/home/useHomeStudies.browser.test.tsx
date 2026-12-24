import { RegistryContext } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import type { EnvironmentProject } from "@ntpo/client-runtime/state/models";
import { EnvironmentId, ProjectId } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { useHomeStudies } from "./useHomeStudies";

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
    </div>
  );
}

it("tracks failing environment IDs and does not refetch when projects array identity changes", async () => {
  readMock.mockReset().mockImplementation(async ({ projectId }: { projectId: ProjectId }) => {
    if (projectId === ProjectId.make("p-remote")) {
      return { ok: false, failure: { kind: "unavailable" } };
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
