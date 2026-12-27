import { EnvironmentId, type ExperimentLogEntry, ProjectId, ResearchError } from "@ntpo/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({ configs: new Map<string, { experimentLog?: boolean }>() }));

vi.mock(import("~/state/entities"), async (original) => ({
  ...(await original()),
  useServerConfigs: (() => state.configs) as never,
}));

import { AppAtomRegistryProvider } from "~/rpc/atomRegistry";
import { render } from "../../../test/render";
import { researchRpc } from "../rpc";
import { experimentMemoryScope } from "./experimentMemory.testkit";
import { useExperimentLog } from "./useExperimentLog";

const draft = { verdict: "hold", doNotRetry: false, title: "새 기록" } as const;

function setup(configs: ReadonlyArray<readonly [string, { experimentLog?: boolean }]>) {
  state.configs = new Map(configs);
}

function Log({ environment }: { readonly environment?: string }) {
  const log = useExperimentLog({
    ...(environment === undefined ? {} : { environmentId: EnvironmentId.make(environment) }),
    projectId: "mine",
  });
  return (
    <div>
      <p>{log.loading ? "loading" : log.mode}</p>
      {log.error === null ? null : <p role="alert">{log.error}</p>}
      <ul>
        {log.entries.map((entry) => (
          <li key={entry.id}>{entry.title}</li>
        ))}
      </ul>
      <button onClick={() => void log.putEntry(draft)}>add</button>
      <button onClick={() => void log.reload()}>reload</button>
    </div>
  );
}

const diskError = new ResearchError({ reason: "storage", message: "disk I/O" });

const DISK_ERROR_TEXT = "저장소 오류가 났어요. 잠시 후 다시 시도해 주세요. 서버 메시지: disk I/O";

const saved = (title: string): ExperimentLogEntry => ({
  ...draft,
  entryId: title,
  projectId: ProjectId.make("mine"),
  revision: 1,
  title,
  measured: false,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
});

it("shares one server log between views and keeps its entries when a reload fails", async () => {
  setup([["shared", { experimentLog: true }]]);
  using _memory = experimentMemoryScope([{ title: "브라우저 기록" }]);
  using list = vi.spyOn(researchRpc.experimentLogList, "run").mockResolvedValue(
    AsyncResult.success({
      entries: [saved("서버 기록")],
      settings: { projectId: ProjectId.make("mine"), autoInject: true },
    }),
  );
  using _put = vi
    .spyOn(researchRpc.experimentLogPut, "run")
    .mockResolvedValue(AsyncResult.success({ entry: saved("새 기록") }));
  await using screen = await render(
    <AppAtomRegistryProvider>
      <Log environment="shared" />
      <Log environment="shared" />
    </AppAtomRegistryProvider>,
  );
  await expect.element(screen.getByText("서버 기록").nth(1)).toBeVisible();
  expect(list).toHaveBeenCalledTimes(1);
  await expect.element(screen.getByText("브라우저 기록")).not.toBeInTheDocument();

  await screen.getByRole("button", { name: "add" }).first().click();
  await expect.element(screen.getByText("새 기록").nth(1)).toBeVisible();

  list.mockResolvedValue(AsyncResult.failure(Cause.fail(diskError)));
  await screen.getByRole("button", { name: "reload" }).first().click();
  await expect.element(screen.getByRole("alert").first()).toHaveTextContent(DISK_ERROR_TEXT);
  await expect.element(screen.getByText("서버 기록").first()).toBeVisible();
});

it("shows why the first read failed instead of an empty log", async () => {
  setup([["down", { experimentLog: true }]]);
  using _memory = experimentMemoryScope();
  using _list = vi
    .spyOn(researchRpc.experimentLogList, "run")
    .mockResolvedValue(AsyncResult.failure(Cause.fail(diskError)));
  await using screen = await render(
    <AppAtomRegistryProvider>
      <Log environment="down" />
    </AppAtomRegistryProvider>,
  );
  await expect.element(screen.getByRole("alert")).toHaveTextContent(DISK_ERROR_TEXT);
  await expect.element(screen.getByText("server", { exact: true })).toBeVisible();
});

it.each([
  { name: "an older server", environment: "old" },
  { name: "no environment", environment: undefined },
])("keeps using the browser's records with $name", async ({ environment }) => {
  setup([["old", {}]]);
  using _memory = experimentMemoryScope([{ title: "브라우저 기록" }]);
  using list = vi.spyOn(researchRpc.experimentLogList, "run");
  await using screen = await render(<Log {...(environment ? { environment } : {})} />);
  await expect.element(screen.getByText("local")).toBeVisible();
  await expect.element(screen.getByText("브라우저 기록")).toBeVisible();
  await screen.getByRole("button", { name: "add" }).click();
  await expect.element(screen.getByText("새 기록")).toBeVisible();
  expect(list).not.toHaveBeenCalled();
});
