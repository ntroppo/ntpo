import "~/index.css";

import { EnvironmentId, ProjectId } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

const state = vi.hoisted(() => ({
  configs: new Map<string, { experimentLog?: boolean }>(),
  projects: [] as { environmentId: string; id: string; title: string }[],
}));

vi.mock(import("~/state/entities"), async (original) => ({
  ...(await original()),
  useServerConfigs: (() => state.configs) as never,
  readProjects: (() => state.projects) as never,
}));

import { ToastProvider } from "~/components/ui/toast";
import { render } from "../../../test/render";
import { ResearchHost } from "../context";
import { captureBoard } from "../shell/researchBoard.testkit";
import { EXPERIMENT_LOG_MIGRATED_KEY } from "./experimentLogMigration";
import { experimentLogServer, serverLogEntry } from "./experimentLogServer.testkit";
import { experimentMemoryScope } from "./experimentMemory.testkit";
import { ExperimentMemoryBanner } from "./ExperimentMemoryBanner";
import { EXPERIMENT_MEMORY_STORAGE_KEY } from "./experimentMemoryStore";
import { ExperimentMemoryTimeline } from "./ExperimentMemoryTimeline";

const project = (environment: string) => ({
  environmentId: environment,
  id: "mine",
  title: "내 것",
});

function setup(environment: string, projects = [project(environment)]) {
  state.configs = new Map([[environment, { experimentLog: true }]]);
  state.projects = projects;
  localStorage.removeItem(EXPERIMENT_LOG_MIGRATED_KEY);
  return EnvironmentId.make(environment);
}

const empty = "아직 저장한 실험이 없어요. 기록을 추가하면 다음 연구 설계에 참고해요.";

it("tells measured results from notes and undoes a delete on the server", async () => {
  const environmentId = setup("undo");
  using _memory = experimentMemoryScope();
  using server = experimentLogServer([
    serverLogEntry({ revision: 4 }),
    serverLogEntry({ entryId: "e2", title: "KV 캐시", verdict: "success", measured: true }),
  ]);
  await using screen = await render(
    <ToastProvider>
      <ExperimentMemoryTimeline environmentId={environmentId} projectKey="mine" />
    </ToastProvider>,
  );
  await expect.element(screen.getByText("서버 동기화됨")).toBeVisible();
  const rows = screen.getByRole("listitem");
  await expect.element(rows.filter({ hasText: "KV 캐시" }).getByText("측정 결과")).toBeVisible();
  await expect
    .element(rows.filter({ hasText: "배치 크기 512" }).getByText("메모", { exact: true }))
    .toBeVisible();
  await captureBoard("experiment-log-server");

  await screen.getByRole("button", { name: "삭제: 배치 크기 512" }).click();
  await screen.getByRole("button", { name: "삭제 확인: 배치 크기 512" }).click();
  await expect
    .element(screen.getByRole("heading", { name: "배치 크기 512" }))
    .not.toBeInTheDocument();
  expect(server.rows.get("e1")).toMatchObject({ revision: 5, deletedAt: expect.any(String) });

  await page.getByRole("button", { name: "실행 취소" }).click();
  await expect.element(screen.getByRole("heading", { name: "배치 크기 512" })).toBeVisible();
  expect(server.rows.get("e1")).toMatchObject({ revision: 6 });
  expect(server.rows.get("e1")?.deletedAt).toBeUndefined();
});

it("keeps the typed text through an edit conflict and saves it over the newer version", async () => {
  const environmentId = setup("conflict");
  using _memory = experimentMemoryScope();
  using server = experimentLogServer([serverLogEntry({ runId: "run-1" })]);
  await using screen = await render(
    <ExperimentMemoryTimeline environmentId={environmentId} projectKey="mine" />,
  );
  await screen.getByRole("button", { name: "수정: 배치 크기 512" }).click();
  const title = screen.getByRole("textbox", { name: "제목" });
  await title.fill("내가 고친 제목");
  server.changeElsewhere("e1", { title: "다른 사람이 고친 제목" });
  await screen.getByRole("button", { name: "저장", exact: true }).click();
  await expect
    .element(screen.getByRole("alert"))
    .toMatchTextContent(/다른 곳에서 이 기록을 고쳤어요/);
  await expect.element(title).toHaveValue("내가 고친 제목");
  expect(server.rows.get("e1")?.title).toBe("다른 사람이 고친 제목");
  await captureBoard("experiment-log-edit-conflict");

  await screen.getByRole("button", { name: "내 내용으로 저장" }).click();
  await expect.element(screen.getByRole("heading", { name: "내가 고친 제목" })).toBeVisible();
  expect(server.rows.get("e1")).toMatchObject({ revision: 3, runId: "run-1" });
});

it("loads the newer version into the form only when asked", async () => {
  const environmentId = setup("load-latest");
  using _memory = experimentMemoryScope();
  using server = experimentLogServer([serverLogEntry()]);
  await using screen = await render(
    <ExperimentMemoryTimeline environmentId={environmentId} projectKey="mine" />,
  );
  await screen.getByRole("button", { name: "수정: 배치 크기 512" }).click();
  server.changeElsewhere("e1", { title: "다른 사람이 고친 제목" });
  await screen.getByRole("button", { name: "저장", exact: true }).click();
  await screen.getByRole("button", { name: "최신 내용 불러오기" }).click();
  await expect
    .element(screen.getByRole("textbox", { name: "제목" }))
    .toHaveValue("다른 사람이 고친 제목");
  await expect.element(screen.getByRole("alert")).not.toBeInTheDocument();
});

it("keeps the open edit when someone else deletes the record, and saves it as a new one", async () => {
  const environmentId = setup("deleted-elsewhere");
  using _memory = experimentMemoryScope();
  using server = experimentLogServer([serverLogEntry()]);
  await using screen = await render(
    <ExperimentMemoryTimeline environmentId={environmentId} projectKey="mine" />,
  );
  await screen.getByRole("button", { name: "수정: 배치 크기 512" }).click();
  const title = screen.getByRole("textbox", { name: "제목" });
  await title.fill("내가 고친 제목");
  server.changeElsewhere("e1", { deletedAt: "2026-12-02T00:00:00.000Z" });
  await screen.getByRole("button", { name: "저장", exact: true }).click();
  await expect.element(screen.getByText(empty)).toBeVisible();
  await expect.element(title).toHaveValue("내가 고친 제목");
  await screen.getByRole("button", { name: "새 기록으로 저장" }).click();
  await expect.element(screen.getByRole("heading", { name: "내가 고친 제목" })).toBeVisible();
  expect(server.rows.get("e1")?.deletedAt).toBeDefined();
});

it("does not pass off a failed read as an empty log, and recovers on retry", async () => {
  const environmentId = setup("unread");
  using _memory = experimentMemoryScope();
  using server = experimentLogServer([serverLogEntry()]);
  server.offline = true;
  await using screen = await render(
    <ExperimentMemoryTimeline
      environmentId={environmentId}
      projectKey="mine"
      onSyncRepo={async () => ({ status: "saved", path: "x" })}
    />,
  );
  await expect
    .element(screen.getByRole("alert"))
    .toMatchTextContent(/실험 기록을 불러오지 못했어요.*disk I\/O/);
  await expect.element(screen.getByText("동기화 안 됨")).toBeVisible();
  await expect.element(screen.getByText(empty)).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: ".ntpo/experiment-memory.md 저장" }))
    .toBeDisabled();

  server.offline = false;
  await screen.getByRole("button", { name: "다시 시도" }).click();
  await expect.element(screen.getByRole("heading", { name: "배치 크기 512" })).toBeVisible();
  await expect.element(screen.getByText("서버 동기화됨")).toBeVisible();
});

it("copies this project's browser records to the server, reports each outcome and keeps the originals", async () => {
  const environmentId = setup("migrate");
  using _memory = experimentMemoryScope([
    { title: "옮길 기록" },
    { title: "거절될 기록" },
    { title: "다른 프로젝트", projectKey: "other" },
  ]);
  const raw = localStorage.getItem(EXPERIMENT_MEMORY_STORAGE_KEY);
  using server = experimentLogServer();
  // The report view gets its server from the surrounding research views and starts out hidden.
  await using screen = await render(
    <ResearchHost value={environmentId}>
      <ExperimentMemoryBanner projectKey="mine" />
      <ExperimentMemoryTimeline projectKey="mine" inReport />
    </ResearchHost>,
  );
  const banner = screen.getByRole("group", { name: "이 기기의 기록 옮기기" });
  await expect.element(screen.getByText("이 기기에만 있는 실험 기록 2건이 있어요")).toBeVisible();
  await expect.element(banner).toMatchTextContent(/연결한 모든 사람이 볼 수 있어요/);
  await captureBoard("experiment-log-migration");
  await banner.getByRole("button", { name: "서버로 옮기기" }).click();

  await expect.element(banner.getByText("1건을 서버로 옮겼어요.")).toBeVisible();
  await expect.element(banner.getByText("1건은 서버가 받지 않았어요.")).toBeVisible();
  await expect.element(banner.getByText("거절될 기록: log is full")).toBeVisible();
  await expect.element(banner.getByText("이 기기에만 있는 실험 기록이 1건 있어요.")).toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "옮길 기록" })).toBeVisible();
  expect([...server.rows.values()].map((row) => row.title)).toEqual(["옮길 기록"]);
  expect(localStorage.getItem(EXPERIMENT_MEMORY_STORAGE_KEY)).toBe(raw);
});

it.each([
  { name: "ambiguous", projects: ["ambiguous", "twin"], says: /같은 프로젝트가 여러 서버에 있어/ },
  { name: "elsewhere", projects: ["twin"], says: /프로젝트를 찾지 못해/ },
])("copies nothing when the destination is $name", async ({ name, projects, says }) => {
  const environmentId = setup(name, projects.map(project));
  using _memory = experimentMemoryScope([{ title: "옮길 기록" }]);
  using server = experimentLogServer();
  await using screen = await render(
    <ExperimentMemoryTimeline environmentId={environmentId} projectKey={ProjectId.make("mine")} />,
  );
  await screen.getByRole("button", { name: "서버로 옮기기" }).click();
  await expect.element(screen.getByText(says)).toBeVisible();
  expect(server.rows.size).toBe(0);
});
