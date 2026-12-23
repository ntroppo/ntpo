import { scopedThreadKey, scopeThreadRef } from "@ntpo/client-runtime/environment";
import { EnvironmentId, type ResearchStudyState } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { useComposerDraftStore } from "~/composerDraftStore";
import { render } from "../../../test/render";
import { ResearchLiveBoard } from "../board/ResearchLiveBoard";
import {
  createFakeResearch,
  ok,
  PROJECT_ID,
  THREAD_ID,
  threadContextFixture,
} from "../fixtures.testkit";
import { ResearchHarness, researchLocaleScope } from "../harness.testkit";
import { readPosition, writePosition } from "../shell/readingPosition";
import { studyStateFixture, reviewedStudyFixture } from "../shell/researchBoard.testkit";

vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  useThreadProjection: () => ({ projection: { messages: [] } }),
  useQuietThreadProjection: () => ({ projection: { messages: [] } }),
}));

function board(environment: string, study: ResearchStudyState) {
  const threadRef = scopeThreadRef(EnvironmentId.make(environment), THREAD_ID);
  const fake = createFakeResearch({
    threadContext: () => ok(threadContextFixture()),
    workspaceStateGet: () => ok({ payloadJson: null, updatedAt: null }),
    studyStateGet: () => ok(study),
  });
  const view = (
    <ResearchHarness key={environment} fake={fake}>
      <ResearchLiveBoard threadRef={threadRef} projectId={PROJECT_ID} />
    </ResearchHarness>
  );
  return { fake, threadRef, view };
}

it("reads saved entries newest first and branches without editing the record or executing", async () => {
  using _locale = researchLocaleScope("ko");
  const initial = {
    ...studyStateFixture(),
    journal: [
      { kind: "question", text: "왜 달라질까?", entryId: "initial", createdAt: 1 },
      {
        kind: "observation",
        text: "첫 실행에서만 차이가 났다",
        entryId: "observation",
        source: "부록 A · 표 2",
        runId: "private-run-id",
        createdAt: 3,
      },
      {
        kind: "branch",
        text: "첫 요청을 분리해 본다",
        entryId: "reason",
        source: "private-study-id",
        createdAt: 2,
      },
      { kind: "pin", text: "pin-only", entryId: "pin", createdAt: 4 },
    ],
  } satisfies ResearchStudyState;
  const shell = board("journal-branch", initial);
  await using screen = await render(shell.view);
  await screen.getByRole("button", { name: "연구 도구 더보기" }).click();
  expect(page.getByRole("menuitem", { name: "기록 · 근거" }).query()).toBeNull();
  await page.getByRole("menuitem", { name: "연구 설정" }).click();
  const dialog = page.getByRole("dialog", { name: "연구 설정" });
  await expect.element(dialog.getByText("첫 실행에서만 차이가 났다")).not.toBeVisible();
  await dialog.getByText("연구 기록", { exact: true }).click();
  const entries = dialog.getByRole("region", { name: "저장된 기록" });
  await expect.element(entries.getByText("첫 실행에서만 차이가 났다")).toBeVisible();
  const items = entries.getByRole("listitem").elements();
  expect(items.map((item) => item.querySelector("time")?.dateTime)).toEqual(
    [3, 2, 1].map((value) => new Date(value).toISOString()),
  );
  expect(items[0]?.textContent).toContain("부록 A · 표 2");
  expect(items[1]?.textContent).toContain("첫 요청을 분리해 본다");
  expect(items[2]?.textContent).toContain("왜 달라질까?");
  expect(dialog.element().textContent).not.toMatch(
    /연구 흐름|미기록|private-run-id|private-study-id|pin-only/u,
  );
  expect(dialog.getByRole("textbox", { name: /연구 기록 내용|근거 출처/u }).query()).toBeNull();
  expect(dialog.getByRole("combobox", { name: "기록 종류" }).query()).toBeNull();
  expect(dialog.getByRole("button", { name: "기록 추가" }).query()).toBeNull();
  expect(dialog.getByRole("button", { name: "가설 분기" }).query()).toBeNull();
  await dialog.getByRole("button", { name: "연구 관리" }).click();
  await expect.element(dialog.getByRole("button", { name: "이전 연구 열기" })).toBeVisible();
  await page.getByRole("button", { name: "가설 분기" }).click();
  expect(screen.getByText("어떤 실행 계획으로 진행할까요?").all()).toHaveLength(0);
  await expect
    .element(
      screen
        .getByRole("region", { name: "현재 연구 설계 요약" })
        .getByText(initial.study?.hypothesis ?? ""),
    )
    .toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "이 설계로 계획 만들기" }))
    .toBeDisabled();
  expect(shell.fake.inputsOf("studyEntryAdd")).toHaveLength(0);
  expect(shell.fake.inputsOf("studyConfigure")).toHaveLength(0);
});

it("keeps local notes private and unchanged when reading another host's saved records", async () => {
  using _locale = researchLocaleScope("en");
  const current = reviewedStudyFixture();
  if (!current.study) throw Error("Missing test study");
  const a = board("journal-local", {
    ...current,
    journal: (["pin", "unpin", "archive", "restore"] as const).map((kind, createdAt) => ({
      entryId: kind,
      kind,
      text: kind,
      createdAt,
    })),
  });
  const original = "Saved note\n  Keep  2 × 5 ms exactly.";
  const b = board("journal-remote", {
    ...current,
    journal: [{ entryId: "saved", kind: "note", text: original, runId: "run_1", createdAt: 5 }],
  });
  const { projectId, studyId, authorityId } = current.study;
  const key =
    "journal:" + JSON.stringify([scopedThreadKey(a.threadRef), projectId, studyId, authorityId]);
  const previous = readPosition(key);
  const draft = JSON.stringify({
    kind: "note",
    body: "Local text",
    source: "private.csv",
    runId: "run_1",
  });
  try {
    expect(writePosition(key, draft)).toBe(true);
    await using screen = await render(a.view);
    const display = screen.getByRole("combobox", { name: "Display measurements" });
    await expect.element(display).toBeVisible();
    const entries = screen.getByRole("region", { name: "Saved entries" });
    const history = screen.getByText("Study history", { exact: true });
    expect(history.query()).toBeNull();
    expect(screen.getByRole("textbox", { name: "Entry text" }).query()).toBeNull();
    await screen.rerender(b.view);
    await history.click();
    await expect.element(entries.getByText(/Saved note/u)).toBeVisible();
    expect(entries.element().textContent).toContain(original);
    expect(entries.element().textContent).toContain("standard");
    expect(entries.element().textContent).not.toMatch(/Local text|private\.csv|run_1/u);
    await screen.rerender(a.view);
    await expect.element(display).toBeVisible();
    expect(history.query()).toBeNull();
    expect(readPosition(key)).toBe(draft);
    expect(a.fake.inputsOf("studyEntryAdd")).toHaveLength(0);
    expect(b.fake.inputsOf("studyEntryAdd")).toHaveLength(0);
  } finally {
    writePosition(key, previous);
  }
});

it("protects an attachment-only draft and closes settings only after preparing an explanation", async () => {
  using _locale = researchLocaleScope("ko");
  const shell = board("journal-draft", reviewedStudyFixture());
  const store = useComposerDraftStore.getState();
  const file = new File(["sample"], "notes.txt", { type: "text/plain" });
  store.addFiles(
    shell.threadRef,
    [
      {
        type: "file",
        id: "notes",
        file,
        name: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
      },
    ],
    { appendReference: false },
  );
  try {
    await using screen = await render(shell.view);
    await screen.getByRole("button", { name: "연구 도구 더보기" }).click();
    await page.getByRole("menuitem", { name: "연구 설정" }).click();
    const dialog = page.getByRole("dialog", { name: "연구 설정" });
    await dialog.getByRole("button", { name: "연구 관리" }).click();
    const explain = dialog.getByRole("button", { name: "AI 설명 요청 초안" });
    await explain.click();
    await expect.element(dialog.getByText(/대화에 초안이 있어요/u)).toBeVisible();
    expect(store.getComposerDraft(shell.threadRef)).toMatchObject({
      prompt: "",
      files: [{ id: "notes" }],
    });
    store.clearComposerContent(shell.threadRef);
    await explain.click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(store.getComposerDraft(shell.threadRef)?.prompt).toContain("NTPO_VIEW run_1 chart");
    expect(shell.fake.inputsOf("studyEntryAdd")).toHaveLength(0);
    expect(shell.fake.inputsOf("studyConfigure")).toHaveLength(0);
  } finally {
    store.clearComposerContent(shell.threadRef);
  }
});
