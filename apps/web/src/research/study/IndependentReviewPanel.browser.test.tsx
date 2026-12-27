import {
  MasterRoute,
  ResearchIndependentReviewResult,
  type ResearchIndependentReviewInput,
} from "@ntpo/contracts";
import * as Schema from "effect/Schema";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import {
  createFakeResearch,
  deferred,
  ok,
  reportDocumentFixture,
  researchFails,
  reviewFixture,
} from "../fixtures.testkit";
import type { ResearchResult } from "../client";
import { ResearchHarness, researchLocaleScope } from "../harness.testkit";
import { IndependentReviewPanel } from "./IndependentReviewPanel";

const { reportId, version } = reportDocumentFixture().version;
const routes = Schema.decodeSync(Schema.Array(MasterRoute))([
  { instanceId: "codex", model: "model-a", label: "Codex", destination: "codex" },
  { instanceId: "claude", model: "model-b", label: "Claude", destination: "claude" },
]);

const decodeResult = Schema.decodeSync(ResearchIndependentReviewResult);

function resultFor(
  input: ResearchIndependentReviewInput,
  fields: Partial<ResearchIndependentReviewResult> = {},
): ResearchIndependentReviewResult {
  return decodeResult({
    reportId,
    version,
    blind: input.blind ?? true,
    provider: input.route.instanceId,
    model: input.route.model,
    canAutoApprove: false,
    observations: [{ text: "지연이 28% 줄었습니다.", evidenceIds: ["ev-c"] }],
    interpretations: [],
    counterarguments: [
      {
        text: "캐시 상태가 달랐을 수 있습니다.",
        evidenceIds: ["ev-b"],
        checkExperiment: "캐시를 비우고 다시 측정",
      },
    ],
    questions: [{ text: "부하가 같았나요?", evidenceIds: [], missingControl: "동일 부하 대조군" }],
    droppedCitations: [],
    unverifiedNumberCount: 0,
    summaryComment: "독립 검토 요약",
    commentRecorded: input.recordComment ?? false,
    ...fields,
  });
}

it("requests models only once opened and runs the chosen model blind without a comment", async () => {
  using _locale = researchLocaleScope("ko");
  const reply = deferred<ResearchResult<ResearchIndependentReviewResult>>();
  const fake = createFakeResearch({
    masterModels: () => ok(routes),
    independentReviewRun: () => reply.promise,
  });
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <IndependentReviewPanel reportId={reportId} version={version} ko />
    </ResearchHarness>,
  );
  expect(fake.log).toEqual([]);
  await screen.getByText("독립 검증", { exact: true }).click();
  await expect
    .element(screen.getByRole("checkbox", { name: "결론 숨기고 독립 검증" }))
    .toBeChecked();
  await expect.element(screen.getByText(/원본 측정값·근거만 전송/)).toBeVisible();
  await screen.getByRole("combobox", { name: "검증 모델" }).click();
  await page.getByRole("option", { name: "Claude · model-b" }).click();
  const run = screen.getByRole("button", { name: "독립 검증 실행" });
  await run.click();
  await expect.element(run).toBeDisabled();
  const input = { reportId, version, route: routes[1], blind: true, recordComment: false };
  expect(fake.inputsOf("independentReviewRun")).toEqual([input]);
  reply.resolve(ok(resultFor(fake.inputsOf("independentReviewRun")[0]!)));
  await expect.element(screen.getByText("AI 의견 · claude / model-b · 블라인드")).toBeVisible();
  expect(fake.inputsOf("masterModels")).toHaveLength(1);
});

it("shows grounded counterarguments, citation warnings and the human approval reminder", async () => {
  using _locale = researchLocaleScope("ko");
  const fake = createFakeResearch({
    masterModels: () => ok(routes),
    independentReviewRun: (input) =>
      ok(resultFor(input, { droppedCitations: ["ev-x"], unverifiedNumberCount: 2 })),
  });
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <IndependentReviewPanel reportId={reportId} version={version} ko />
    </ResearchHarness>,
  );
  await screen.getByText("독립 검증", { exact: true }).click();
  await screen.getByRole("button", { name: "독립 검증 실행" }).click();
  const counter = screen.getByRole("region", { name: "반론" });
  await expect.element(counter.getByText("캐시 상태가 달랐을 수 있습니다.")).toBeVisible();
  await expect.element(counter.getByText("확인 실험: 캐시를 비우고 다시 측정")).toBeVisible();
  await expect.element(counter.getByText("근거: ev-b")).toBeVisible();
  await expect.element(screen.getByText("빠진 대조군: 동일 부하 대조군")).toBeVisible();
  await expect
    .element(screen.getByRole("note"))
    .toHaveTextContent(
      "출처를 찾지 못한 인용 1건을 제외했어요. 근거에서 확인하지 못한 수치가 2개 있어요.",
    );
  await expect
    .element(screen.getByText("이 결과는 참고 의견이며 최종 승인은 사람이 결정합니다."))
    .toBeVisible();
});

it("discloses the author conclusion and records a comment only when asked", async () => {
  using _locale = researchLocaleScope("en");
  const fake = createFakeResearch({
    masterModels: () => ok(routes),
    independentReviewRun: (input) => ok(resultFor(input)),
    reviewGet: () => ok(reviewFixture()),
  });
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <IndependentReviewPanel reportId={reportId} version={version} ko={false} />
    </ResearchHarness>,
  );
  await screen.getByText("Independent review", { exact: true }).click();
  await screen.getByRole("checkbox", { name: "Hide author conclusion (blind)" }).click();
  await expect.element(screen.getByText(/Sends the author conclusion/)).toBeVisible();
  await screen.getByRole("checkbox", { name: "Record the result as a review comment" }).click();
  await screen.getByRole("button", { name: "Run independent check" }).click();
  await expect.element(screen.getByText("Recorded as a review comment.")).toBeVisible();
  expect(fake.inputsOf("independentReviewRun")).toMatchObject([
    { blind: false, recordComment: true },
  ]);
});

it("keeps the form after a failed run and retries it", async () => {
  using _locale = researchLocaleScope("ko");
  const replies = [
    () => researchFails("worker_failed", "The independent review was incomplete."),
    (input: ResearchIndependentReviewInput) => ok(resultFor(input)),
  ];
  const fake = createFakeResearch({
    masterModels: () => ok(routes),
    independentReviewRun: (input) => replies.shift()?.(input) ?? researchFails("invalid"),
  });
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <IndependentReviewPanel reportId={reportId} version={version} ko />
    </ResearchHarness>,
  );
  await screen.getByText("독립 검증", { exact: true }).click();
  await screen.getByRole("button", { name: "독립 검증 실행" }).click();
  const alert = screen.getByRole("alert");
  await expect.element(alert.getByText(/The independent review was incomplete\./)).toBeVisible();
  await alert.getByRole("button").click();
  await expect.element(screen.getByRole("region", { name: "반론" })).toBeVisible();
  expect(alert.query()).toBeNull();
});

it("offers another check when no model is configured", async () => {
  using _locale = researchLocaleScope("ko");
  const catalog = [[], routes];
  const fake = createFakeResearch({ masterModels: () => ok(catalog.shift() ?? routes) });
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <IndependentReviewPanel reportId={reportId} version={version} ko />
    </ResearchHarness>,
  );
  await screen.getByText("독립 검증", { exact: true }).click();
  await screen.getByRole("button", { name: "다시 확인" }).click();
  await expect.element(screen.getByRole("button", { name: "독립 검증 실행" })).toBeEnabled();
});
