import "~/index.css";

import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { setResearchLocale } from "../i18n";
import { captureBoard } from "../shell/researchBoard.testkit";
import { experimentMemoryScope } from "./experimentMemory.testkit";
import type { ExperimentMemoryEntry } from "./experimentMemoryModel";
import { useExperimentMemoryStore } from "./experimentMemoryStore";
import { ExperimentMemoryTimeline } from "./ExperimentMemoryTimeline";
import type { ExperimentMemorySaveResult } from "./syncExperimentMemory";

const success = { title: "KV 캐시 적용", result: "p95 142ms → 61ms", serverLabel: "gpu-a" };
const failure = {
  title: "배치 크기 512",
  verdict: "failure",
  doNotRetry: true,
  hypothesis: "처리량이 두 배가 된다",
  change: "batch 256 → 512",
  result: "메모리 부족으로 중단",
  lesson: "256을 넘기지 않기",
} as const;
const hold = { title: "학습률 예열", verdict: "hold" } as const;

it("lists one project's memories and narrows them by verdict and search", async () => {
  using _memory = experimentMemoryScope([
    success,
    failure,
    hold,
    { title: "다른 프로젝트", projectKey: "other" },
  ]);
  await using screen = await render(<ExperimentMemoryTimeline projectKey="mine" />);
  const rows = screen.getByRole("listitem");

  await expect.element(screen.getByText("실패 · 재시도 금지")).toBeVisible();
  await expect.element(screen.getByText("성공 · 채택")).toBeVisible();
  await expect.element(screen.getByText("gpu-a")).toBeVisible();
  await expect.element(screen.getByText("처리량이 두 배가 된다")).toBeVisible();
  await expect.element(screen.getByText("256을 넘기지 않기")).toBeVisible();
  expect(rows.all()).toHaveLength(3);

  await screen.getByRole("button", { name: "실패 기록" }).click();
  await expect.element(screen.getByText(success.title)).not.toBeInTheDocument();
  expect(rows.all()).toHaveLength(1);

  await screen.getByRole("button", { name: "전체" }).click();
  const search = screen.getByRole("searchbox", { name: "실험 기록 검색" });
  await search.fill("GPU-A");
  await expect.element(screen.getByText(failure.title)).not.toBeInTheDocument();
  await expect.element(screen.getByText(success.title)).toBeVisible();
  await search.fill("없는 실험");
  await expect.element(screen.getByText("조건에 맞는 기록이 없어요.")).toBeVisible();
});

it("reads the records oldest first and keeps project numbers through filtering and search", async () => {
  using _memory = experimentMemoryScope();
  // The store stamps the current time, so the timeline's order needs entries with their own.
  useExperimentMemoryStore.setState({
    entries: [hold, failure, success].map((entry, index) => ({
      id: entry.title,
      projectKey: "mine",
      verdict: "success" as const,
      doNotRetry: false,
      createdAt: `2026-12-2${3 - index}T03:00:00.000Z`,
      ...entry,
    })),
  });
  const use = vi.fn<(prompt: string) => void>();
  await page.viewport(360, 900);
  await using screen = await render(
    <ExperimentMemoryTimeline projectKey="mine" onUseInChat={use} />,
  );
  await screen.getByRole("button", { name: "시간순", exact: true }).click();
  const steps = screen.getByRole("list", { name: "실험 기록 시간순" }).getByRole("listitem");
  await expect
    .element(screen.getByText("총 시도 3건 · 개선 1건 · 실패 기록 1건 · 보류 1건"))
    .toBeVisible();
  const headings = () =>
    screen
      .getByRole("heading", { level: 5 })
      .all()
      .map((heading) => heading.element().textContent);
  expect(headings()).toEqual([success.title, failure.title, hold.title]);
  await expect.element(steps.nth(0)).toMatchTextContent(/^#1/);
  await expect.element(steps.nth(2)).toMatchTextContent(/^#3/);
  await expect.element(steps.nth(1).getByText("batch 256 → 512", { exact: true })).toBeVisible();
  await expect
    .element(steps.nth(1).getByText("메모리 부족으로 중단", { exact: true }))
    .toBeVisible();
  await expect.element(steps.nth(1).getByText(/512 → 메모리/)).not.toBeInTheDocument();
  await expect.element(steps.nth(1).getByText("256을 넘기지 않기")).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  await captureBoard("experiment-log-timeline-360");

  await screen.getByRole("button", { name: `채팅에 넣기: ${failure.title}` }).click();
  expect(use).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining("[실패 · 재시도 금지] 배치 크기 512"),
  );

  const search = screen.getByRole("searchbox", { name: "실험 기록 검색" });
  await search.fill(hold.title);
  expect(headings()).toEqual([hold.title]);
  await expect.element(steps.nth(0)).toMatchTextContent(/^#3/);

  await search.fill("");
  await screen.getByRole("button", { name: "실패 기록", exact: true }).click();
  await expect
    .element(screen.getByText("총 시도 1건 · 개선 0건 · 실패 기록 1건 · 보류 0건"))
    .toBeVisible();
  expect(headings()).toEqual([failure.title]);
  await expect.element(steps.nth(0)).toMatchTextContent(/^#2/);

  await screen.getByRole("button", { name: "목록" }).click();
  await expect.element(screen.getByText("실패 · 재시도 금지")).toBeVisible();
});

it("labels the timeline toggle and list in English", async () => {
  using _memory = experimentMemoryScope([success]);
  setResearchLocale("en");
  await using screen = await render(<ExperimentMemoryTimeline projectKey="mine" />);
  await screen.getByRole("button", { name: "Timeline", exact: true }).click();
  await expect.element(screen.getByRole("list", { name: "Experiment log timeline" })).toBeVisible();
});

it("adds a record, changes its retry rule and deletes it after confirming", async () => {
  using _memory = experimentMemoryScope();
  await using screen = await render(<ExperimentMemoryTimeline projectKey="mine" />);
  await expect.element(screen.getByText(/아직 저장한 실험이 없어요/)).toBeVisible();

  await screen.getByRole("button", { name: "기록 추가" }).click();
  const save = screen.getByRole("button", { name: "저장", exact: true });
  await expect.element(save).toBeDisabled();
  await screen.getByRole("button", { name: "실패", exact: true }).click();
  await screen.getByRole("textbox", { name: "제목" }).fill("드롭아웃 0.5");
  await screen.getByRole("textbox", { name: "메모" }).fill("0.3부터 확인하기");
  await save.click();
  await expect.element(screen.getByRole("heading", { name: "드롭아웃 0.5" })).toBeVisible();
  await expect.element(save).not.toBeInTheDocument();

  await screen.getByRole("switch", { name: "재시도 금지: 드롭아웃 0.5" }).click();
  await expect.element(screen.getByText("실패 · 재시도 금지")).toBeVisible();

  await screen.getByRole("button", { name: "삭제: 드롭아웃 0.5" }).click();
  expect(useExperimentMemoryStore.getState().entries).toHaveLength(1);
  await screen.getByRole("button", { name: "삭제 확인: 드롭아웃 0.5" }).click();
  await expect.element(screen.getByText("드롭아웃 0.5")).not.toBeInTheDocument();
  expect(useExperimentMemoryStore.getState().entries).toHaveLength(0);
});

it("counts a title-only record as on hold, not as an improvement", async () => {
  using _memory = experimentMemoryScope();
  await using screen = await render(<ExperimentMemoryTimeline projectKey="mine" />);
  await screen.getByRole("button", { name: "기록 추가" }).click();
  await screen.getByRole("textbox", { name: "제목" }).fill("라벨 스무딩");
  await screen.getByRole("button", { name: "저장", exact: true }).click();
  await screen.getByRole("button", { name: "시간순", exact: true }).click();
  await expect
    .element(screen.getByText("총 시도 1건 · 개선 0건 · 실패 기록 0건 · 보류 1건"))
    .toBeVisible();
});

it("keeps a note apart from the outcome while the result is still missing", async () => {
  using _memory = experimentMemoryScope([
    { title: "학습률 예열", verdict: "hold", change: "warmup 500", lesson: "로그 먼저 보기" },
  ]);
  await using screen = await render(<ExperimentMemoryTimeline projectKey="mine" />);
  await screen.getByRole("button", { name: "시간순", exact: true }).click();
  const step = screen.getByRole("list", { name: "실험 기록 시간순" }).getByRole("listitem");
  await expect.element(step.getByText("warmup 500 (결과 기록 대기)")).toBeVisible();
  await expect.element(step.getByText("로그 먼저 보기", { exact: true })).toBeVisible();
  await expect.element(step.getByText("메모", { exact: true })).toBeVisible();
  const terms = step.getByRole("term").elements();
  expect(terms.map((term) => term.textContent)).toEqual(["결정", "→ 실행"]);
});

it("puts one memory after the chat draft and leaves its own open form alone", async () => {
  using _memory = experimentMemoryScope([failure]);
  await using screen = await render(
    <>
      <ExperimentMemoryTimeline projectKey="mine" />
      <textarea aria-label="메시지" defaultValue="작성 중" />
    </>,
  );
  await screen.getByRole("button", { name: "기록 추가" }).click();
  await screen.getByRole("button", { name: `참고하기: ${failure.title}` }).click();
  await expect
    .element(screen.getByRole("textbox", { name: "메시지" }))
    .toHaveValue(
      "작성 중\n이전 실험 기록이에요. 재시도 금지로 표시한 방법은 다시 제안하지 말아 주세요.\n" +
        "- [실패 · 재시도 금지] 배치 크기 512 / 가설: 처리량이 두 배가 된다 / 변경: batch 256 → 512 / 결과: 메모리 부족으로 중단 / 메모: 256을 넘기지 않기",
    );
  await expect.element(screen.getByRole("textbox", { name: "가설" })).toHaveValue("");
});

it("turns automatic reference off for this project only", async () => {
  using _memory = experimentMemoryScope([success]);
  await using screen = await render(<ExperimentMemoryTimeline projectKey="mine" />);
  const auto = screen.getByRole("switch", { name: "자동 참고" });
  await expect.element(auto).toBeChecked();
  await auto.click();
  await expect.element(auto).not.toBeChecked();
  const { isAutoInjectEnabled } = useExperimentMemoryStore.getState();
  expect([isAutoInjectEnabled("mine"), isAutoInjectEnabled("other")]).toEqual([false, true]);
});

const saveFile = ".ntpo/experiment-memory.md 저장";

it("reports the real outcome of saving the project file", async () => {
  using _memory = experimentMemoryScope([success]);
  const sync = vi
    .fn<(entries: ReadonlyArray<ExperimentMemoryEntry>) => Promise<ExperimentMemorySaveResult>>()
    .mockResolvedValueOnce({ status: "error", error: "디스크가 가득 찼어요" })
    .mockResolvedValueOnce({ status: "saved", path: ".ntpo/experiment-memory.md" });
  await using screen = await render(
    <ExperimentMemoryTimeline projectKey="mine" onSyncRepo={sync} />,
  );
  await screen.getByRole("button", { name: saveFile }).click();
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("파일을 저장하지 못했어요. 디스크가 가득 찼어요");

  await screen.getByRole("button", { name: saveFile }).click();
  const saved = screen.getByText(".ntpo/experiment-memory.md에 저장했어요.");
  await expect.element(saved).toBeVisible();
  await expect.element(screen.getByRole("alert")).not.toBeInTheDocument();
  expect(sync.mock.lastCall?.[0]).toMatchObject([success]);

  // The notice describes the file, so it goes once the file is behind.
  useExperimentMemoryStore
    .getState()
    .addEntry({ projectKey: "mine", verdict: "hold", doNotRetry: false, title: "새 기록" });
  await expect.element(saved).not.toBeInTheDocument();
});

it("asks before an empty list replaces the project file", async () => {
  using _memory = experimentMemoryScope();
  const sync = vi.fn(async () => ({
    status: "saved" as const,
    path: ".ntpo/experiment-memory.md",
  }));
  await using screen = await render(
    <ExperimentMemoryTimeline projectKey="mine" onSyncRepo={sync} />,
  );
  await screen.getByRole("button", { name: saveFile }).click();
  await expect.element(screen.getByRole("alert")).toMatchTextContent(/기존 파일의 기록이 지워져요/);
  expect(sync).not.toHaveBeenCalled();
  await screen.getByRole("button", { name: "빈 파일로 저장" }).click();
  await expect.element(screen.getByText(/에 저장했어요/)).toBeVisible();
  expect(sync).toHaveBeenCalledOnce();
});

it.each([
  { reason: "modified_locally", says: /마지막으로 저장한 내용과 달라요/ },
  {
    reason: "different_project",
    otherProjectTitle: "비전 모델",
    says: /다른 프로젝트 \(비전 모델\)/,
  },
] as const)(
  "overwrites a file with $reason only after the person confirms",
  async ({ says, ...conflict }) => {
    using _memory = experimentMemoryScope([success]);
    const overwrite = vi.fn(async () => ({
      status: "saved" as const,
      path: ".ntpo/experiment-memory.md",
    }));
    const sync = vi.fn(async () => ({ status: "conflict" as const, ...conflict, overwrite }));
    await using screen = await render(
      <ExperimentMemoryTimeline projectKey="mine" onSyncRepo={sync} />,
    );
    const dialog = page.getByRole("alertdialog");
    await screen.getByRole("button", { name: saveFile }).click();
    await expect.element(dialog.getByText(says)).toBeVisible();
    await captureBoard(`experiment-log-conflict-${conflict.reason}`);
    await dialog.getByRole("button", { name: "취소" }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(overwrite).not.toHaveBeenCalled();

    await screen.getByRole("button", { name: saveFile }).click();
    await dialog.getByRole("button", { name: "덮어쓰기" }).click();
    await expect.element(screen.getByText(/에 저장했어요/)).toBeVisible();
    expect(overwrite).toHaveBeenCalledOnce();
  },
);

it("reads the file again when it changed during the review instead of offering to overwrite it", async () => {
  using _memory = experimentMemoryScope([success]);
  const sync = vi
    .fn<(entries: ReadonlyArray<ExperimentMemoryEntry>) => Promise<ExperimentMemorySaveResult>>()
    .mockResolvedValueOnce({ status: "conflict", reason: "changed_while_reviewing" })
    .mockResolvedValueOnce({ status: "saved", path: ".ntpo/experiment-memory.md" });
  await using screen = await render(
    <ExperimentMemoryTimeline projectKey="mine" onSyncRepo={sync} />,
  );
  await screen.getByRole("button", { name: saveFile }).click();
  const dialog = page.getByRole("alertdialog");
  await expect.element(dialog.getByText(/확인하는 동안 파일이 바뀌거나/)).toBeVisible();
  await expect.element(dialog.getByRole("button", { name: "덮어쓰기" })).not.toBeInTheDocument();
  await dialog.getByRole("button", { name: "다시 확인" }).click();
  await expect.element(screen.getByText(/에 저장했어요/)).toBeVisible();
  expect(sync).toHaveBeenCalledTimes(2);
});

it("edits a record in this browser and says where it is kept", async () => {
  using _memory = experimentMemoryScope([failure]);
  await using screen = await render(<ExperimentMemoryTimeline projectKey="mine" />);
  await expect.element(screen.getByText("이 기기 저장")).toBeVisible();
  await screen.getByRole("button", { name: `수정: ${failure.title}` }).click();
  await screen.getByRole("textbox", { name: "제목" }).fill("배치 크기 1024");
  await screen.getByRole("textbox", { name: "메모" }).fill("");
  await screen.getByRole("button", { name: "저장", exact: true }).click();
  await expect.element(screen.getByRole("heading", { name: "배치 크기 1024" })).toBeVisible();
  const [entry] = useExperimentMemoryStore.getState().entries;
  expect(entry).toMatchObject({ result: failure.result, doNotRetry: true });
  expect(entry?.lesson).toBeUndefined();
});

it("shows that a change was not saved when browser storage is full", async () => {
  using _memory = experimentMemoryScope([failure]);
  await using screen = await render(<ExperimentMemoryTimeline projectKey="mine" />);
  using _full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  await screen.getByRole("switch", { name: `재시도 금지: ${failure.title}` }).click();
  await expect.element(screen.getByRole("alert")).toMatchTextContent(/브라우저에 저장하지 못해서/);
  await expect.element(screen.getByText("실패 · 재시도 금지")).toBeVisible();
});

it("stays out of a report until there is a memory, then survives deleting the last one", async () => {
  using _memory = experimentMemoryScope();
  await using screen = await render(<ExperimentMemoryTimeline projectKey="mine" inReport />);
  expect(screen.container.textContent).toBe("");
  const entry = useExperimentMemoryStore
    .getState()
    .addEntry({ projectKey: "mine", verdict: "hold", doNotRetry: false, title: "첫 기록" });
  await expect.element(screen.getByRole("heading", { name: "첫 기록" })).toBeVisible();
  useExperimentMemoryStore.getState().removeEntry(entry?.id ?? "");
  await expect.element(screen.getByText(/아직 저장한 실험이 없어요/)).toBeVisible();
});
