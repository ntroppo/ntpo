import { captureBoard as captureSurface } from "../shell/researchBoard.testkit";
import { RegistryContext } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { researchLocaleScope } from "../harness.testkit";
import { PastResearch } from "./PastResearch";
import { ResearchHome } from "./ResearchHome";
const state = vi.hoisted(() => ({
  projects: ["분류 정확도", "응답 시간", "알림 방식"].map((title, i) => ({
    title,
    environmentId: "local",
    id: "p" + i,
  })),
  memory: vi.fn(async () => ({ ok: true, value: { hits: [] as unknown[] } })),
  read: vi.fn(),
  stageRead: vi.fn(async () => ({ ok: true, value: { payloadJson: null, updatedAt: null } })),
  interviewStep: vi.fn(),
  masterModels: vi.fn(async () => ({ ok: true, value: [] as unknown[] })),
  threads: vi.fn(() => [] as unknown[]),
  create: vi.fn(async () => ({ draftId: "draft-home", threadId: "home-thread" })),
}));
vi.mock("~/env", async (original) => ({
  ...(await original<typeof import("~/env")>()),
  isElectron: true,
}));
vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  useProjects: () => state.projects,
  useQuietThreadShells: () => state.threads(),
  useQuietThreadShell: (ref: unknown) =>
    ref
      ? {
          title:
            typeof ref === "object" && "threadId" in ref && ref.threadId === "next"
              ? "다음 대화"
              : "지난 대화",
          environmentId: "local",
          projectId: "p0",
          archivedAt: null,
          deletedAt: null,
        }
      : null,
  useAllEnvironmentProjectSnapshotsReady: () => true,
  useAllEnvironmentShellsBootstrapped: () => true,
}));
vi.mock("~/state/environments", async (original) => ({
  ...(await original<typeof import("~/state/environments")>()),
  usePrimaryEnvironmentId: () => "local",
  useEnvironments: () => ({ isReady: true, environments: [{ environmentId: "local" }] }),
  useEnvironmentIdentities: () => [{ environmentId: "local", label: "workstation-7" }],
}));
vi.mock("../environmentClient", async () => {
  const { Atom } = await import("effect/reactivity");
  const permissions = Atom.make({});
  const client = {
    memorySearch: state.memory,
    studyStateGet: state.read,
    workspaceStateGet: state.stageRead,
    studyInterviewStep: state.interviewStep,
    masterModels: state.masterModels,
  };
  return { researchPermissionsAtom: () => permissions, environmentResearchClient: () => client };
});
vi.mock("~/hooks/useScratchProject", () => ({
  useScratchProject: () => ({ scratchEnvironmentId: () => "local" }),
}));
it("shows three past findings under the guided question and clears them as the question changes", async () => {
  using _locale = researchLocaleScope("ko");
  state.read.mockReset().mockResolvedValue({ ok: true, value: { study: null } });
  const registry = AtomRegistry.make();
  await page.viewport(1440, 900);
  await using screen = await render(
    <RegistryContext.Provider value={registry}>
      <ResearchHome onDefaultChat={() => {}} />
    </RegistryContext.Provider>,
  );
  await screen.getByRole("textbox").fill("배치 크기를 바꾸면 응답 시간이 줄어들까?");
  state.memory.mockResolvedValueOnce({
    ok: true,
    value: {
      hits: [
        {
          id: "run-1",
          kind: "result",
          text: "배치 크기 32에서 p95 응답 시간이 182ms로 줄었어요.",
          projectTitle: "추론 속도 비교",
        },
        {
          id: "choice",
          kind: "decision",
          text: "응답 시간은 평균 대신 p95로 비교하기로 했어요.",
          projectTitle: "서비스 지연 측정",
        },
        {
          id: "run-3",
          kind: "result",
          text: "배치 크기 64에서 처리량이 12% 늘었어요.",
          projectTitle: "처리량 실험",
        },
      ].map((h) => ({ ...h, projectId: "p0", threadId: "home-thread", recordedAt: "2026-12-17" })),
    },
  });
  await screen.getByRole("button", { name: "연구 설계", exact: true }).click();
  await captureSurface("memory-start-before");
  const region = screen.getByRole("region", { name: "지난 연구에서" });
  await expect.element(region).toBeVisible();
  expect(state.memory).toHaveBeenCalledWith({
    query: "배치 크기를 바꾸면 응답 시간이 줄어들까?",
    limit: 3,
  });
  expect(region.getByRole("link", { name: "원래 연구 보기" }).elements()).toHaveLength(3);
  await captureSurface("memory-start-after");
  await screen.getByRole("textbox").fill("");
  expect(region.query()).toBeNull();
});

const studyHits = [
  {
    id: "run-a",
    kind: "result",
    text: "배치 크기가 지연에 주는 영향은? · batch 32: latency_ms=182 ms vs baseline 200 ms (delta -18) [가설 지지]",
    projectTitle: "추론 속도",
    studyId: "s1",
    runId: "run-a",
    recordedAt: "2026-12-17T09:00:00.000Z",
  },
  {
    id: "s1:k1",
    kind: "decision",
    text: "지연 비교는 배치 32로 고정해요",
    projectTitle: "추론 속도",
    studyId: "s1",
    recordedAt: "2026-12-16T09:00:00.000Z",
  },
  {
    id: "study-report@1",
    kind: "report",
    text: "배치 지연 보고서 · 배치 32가 가장 빨랐어요",
    projectTitle: "추론 속도",
    studyId: "s1",
    reportId: "study-report",
    version: 1,
    recordedAt: "2026-12-15T09:00:00.000Z",
  },
].map((hit) => ({
  threadId: null,
  reportId: null,
  version: null,
  runId: null,
  projectId: "p0",
  store: "research",
  visibility: "personal",
  ...hit,
}));

it("labels study results, decisions and reports and hands a chosen one to the question", async () => {
  using _locale = researchLocaleScope("ko");
  state.memory.mockReset().mockResolvedValue({ ok: true, value: { hits: studyHits } });
  const onCite = vi.fn();
  await page.viewport(390, 844);
  await using screen = await render(
    <RegistryContext.Provider value={AtomRegistry.make()}>
      <PastResearch
        environmentId={"local" as never}
        question="배치 크기와 지연"
        openStudy={() => true}
        onCite={onCite}
      />
    </RegistryContext.Provider>,
  );
  const region = screen.getByRole("region", { name: "지난 연구에서" });
  await expect.element(region).toBeVisible();
  for (const badge of ["결과", "결정", "보고서"])
    await expect.element(region.getByText(badge, { exact: true })).toBeVisible();
  await expect.element(region.getByText("2026-12-17")).toBeVisible();
  await captureSurface("memory-study-hits");
  await region.getByRole("button", { name: "질문에 인용" }).nth(1).click();
  expect(onCite).toHaveBeenCalledWith(expect.objectContaining({ id: "s1:k1" }));
});

it("copies a cited finding with its project and record when no question owner takes it", async () => {
  using _locale = researchLocaleScope("en");
  state.memory.mockReset().mockResolvedValue({ ok: true, value: { hits: studyHits } });
  await using screen = await render(
    <RegistryContext.Provider value={AtomRegistry.make()}>
      <PastResearch
        environmentId={"local" as never}
        question="batch latency"
        openStudy={() => true}
      />
    </RegistryContext.Provider>,
  );
  using write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  const region = screen.getByRole("region", { name: "From past studies" });
  await expect.element(region.getByText("Decision", { exact: true })).toBeVisible();
  await region.getByRole("button", { name: "Copy citation" }).first().click();
  await expect.element(region.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(write).toHaveBeenCalledWith(
    "[추론 속도 · run-a] 배치 크기가 지연에 주는 영향은? · batch 32: latency_ms=182 ms vs baseline 200 ms (delta -18) [가설 지지]",
  );
  expect(region.getByRole("button", { name: "Copy citation" }).elements()).toHaveLength(2);
});
