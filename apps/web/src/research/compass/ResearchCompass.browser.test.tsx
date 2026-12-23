import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import {
  compassFixture,
  createFakeResearch,
  decisionFixture,
  directionPreviewFixture,
  ok,
  PROJECT_ID,
  researchFails,
  SHA_A,
} from "../fixtures.testkit";
import { expectTextIn, ResearchHarness, researchLocaleScope } from "../harness.testkit";
import { ResearchCompass } from "./ResearchCompass";

const setup = () => researchLocaleScope("ko");

describe("research compass", () => {
  it("pins the goal and the locked decisions above the work", async () => {
    using _locale = setup();
    const fake = createFakeResearch({
      compassGet: () =>
        ok(
          compassFixture({
            lockedDecisions: [
              decisionFixture(),
              decisionFixture({
                id: "rd_paths",
                choice: {
                  optionId: null,
                  label: "runs/ 덮어쓰기 금지",
                  rationale: "",
                  proposedBy: "agent",
                },
              }),
            ],
          }),
        ),
    });
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <ResearchCompass projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    await expectTextIn(screen.getByTestId("compass-goal"), "소형 모델 검증 정확도 72%");
    await expect.element(screen.getByText("데이터셋 v2 고정")).toBeVisible();
    await expect.element(screen.getByText("runs/ 덮어쓰기 금지")).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "고정한 결정 2건" })).toBeVisible();
  });

  it("saves the goal against the revision it was read at", async () => {
    using _locale = setup();
    const fake = createFakeResearch({
      compassGet: () => ok(compassFixture({ revision: 3 })),
      compassUpdate: (input) => ok(compassFixture({ revision: 4, goal: input.goal })),
      directionContextPreview: () => ok(directionPreviewFixture()),
    });
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <ResearchCompass projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    await userEvent.click(screen.getByRole("button", { name: "목표 편집" }));
    const goal = screen.getByRole("textbox", { name: "연구 목표" });
    await userEvent.clear(goal);
    await userEvent.type(goal, "정확도 75%");
    await userEvent.click(screen.getByRole("button", { name: "목표 저장" }));
    await vi.waitFor(() =>
      expect(fake.inputsOf("compassUpdate")).toEqual([
        {
          projectId: PROJECT_ID,
          expectedRevision: 3,
          goal: "정확도 75%",
          constraints: ["GPU 예산 4시간"],
        },
      ]),
    );
    await expectTextIn(screen.getByTestId("compass-goal"), "정확도 75%");
  });

  it("reloads the latest compass and says so when another edit won", async () => {
    using _locale = setup();
    const reads = [
      compassFixture({ revision: 3 }),
      compassFixture({ revision: 5, goal: "다른 사람이 바꾼 목표" }),
    ];
    const fake = createFakeResearch({
      compassGet: () => ok(reads.length > 1 ? reads.shift()! : reads[0]!),
      compassUpdate: () => researchFails("revision_conflict", "expected 3, found 5"),
    });
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <ResearchCompass projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    await userEvent.click(screen.getByRole("button", { name: "목표 편집" }));
    await userEvent.click(screen.getByRole("button", { name: "목표 저장" }));
    await expect.element(screen.getByTestId("compass-reloaded")).toBeVisible();
    await expect
      .element(screen.getByRole("textbox", { name: "연구 목표" }))
      .toHaveValue("다른 사람이 바꾼 목표");
    await expect.element(screen.getByText("개정 5")).toBeVisible();
  });

  it("keeps the direction opt-in locked until the exact payload is shown", async () => {
    using _locale = setup();
    const fake = createFakeResearch({
      compassGet: () => ok(compassFixture()),
      directionContextPreview: () => ok(directionPreviewFixture({ enabled: false })),
      directionContextSet: (input) =>
        ok(compassFixture({ revision: 4, directionContextEnabled: input.enabled })),
    });
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <ResearchCompass projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    await userEvent.click(screen.getByRole("button", { name: "연구 방향 공유 꺼짐" }));
    const toggle = screen.getByRole("switch");
    await expect.element(toggle).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(toggle);
    expect(fake.inputsOf("directionContextSet")).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "보낼 내용 보기" }));
    await expectTextIn(screen.getByTestId("direction-payload"), "NTPO_DIRECTION_V1");
    await expectTextIn(screen.getByTestId("direction-meta"), `39바이트 · SHA-256 ${SHA_A}`);
    await expect.element(toggle).toHaveAttribute("aria-disabled", "false");
    await userEvent.click(toggle);
    await vi.waitFor(() =>
      expect(fake.inputsOf("directionContextSet")).toEqual([
        { projectId: PROJECT_ID, expectedRevision: 3, enabled: true },
      ]),
    );
    await expect.element(screen.getByRole("button", { name: "연구 방향 공유 중" })).toBeVisible();
  });

  it("opens locked decisions editor when a locked decision chip is clicked", async () => {
    using _locale = setup();
    const fake = createFakeResearch({
      compassGet: () => ok(compassFixture()),
      inboxList: () => ok({ cards: [] }),
    });
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <ResearchCompass projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    const chip = screen.container.querySelector<HTMLButtonElement>(
      '[data-decision-chip="rd_dataset"]',
    );
    if (!chip) throw new Error("Expected clickable locked decision chip");
    expect(chip.tagName).toBe("BUTTON");
    expect(chip.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(chip);
    await expect.element(screen.getByRole("list", { name: "고정한 결정" })).toBeVisible();
    expect(chip.getAttribute("aria-expanded")).toBe("true");
  });

  it("withdraws a decision only after an explicit confirmation", async () => {
    using _locale = setup();
    let locked = [decisionFixture()];
    const fake = createFakeResearch({
      compassGet: () => ok(compassFixture({ lockedDecisions: locked })),
      decisionWithdraw: () => {
        locked = [];
        return ok(
          decisionFixture({ status: "withdrawn", withdrawnAt: "2026-12-05T04:00:00.000Z" }),
        );
      },
      inboxList: () => ok({ cards: [] }),
      directionContextPreview: () => ok(directionPreviewFixture()),
    });
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <ResearchCompass projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    await userEvent.click(screen.getByRole("button", { name: "고정한 결정 1건" }));
    await userEvent.click(screen.getByRole("button", { name: "고정 해제" }));
    await expect.element(page.getByRole("alertdialog")).toBeVisible();
    expect(fake.inputsOf("decisionWithdraw")).toEqual([]);
    await userEvent.click(page.getByTestId("withdraw-confirm"));
    await vi.waitFor(() =>
      expect(fake.inputsOf("decisionWithdraw")).toEqual([
        { decisionId: "rd_dataset", confirm: true },
      ]),
    );
    await expect.element(screen.getByRole("button", { name: "고정한 결정 없음" })).toBeVisible();
    await expect.element(screen.getByRole("list", { name: "고정한 결정" })).toHaveFocus();
  });

  it("locks a decision directly with its rules and re-reads the compass", async () => {
    using _locale = setup();
    let locked = [decisionFixture()];
    const fake = createFakeResearch({
      compassGet: () => ok(compassFixture({ lockedDecisions: locked })),
      decisionLock: (input) => {
        const decision = decisionFixture({
          id: "rd_seed",
          question: input.question,
          choice: {
            optionId: null,
            label: input.label,
            rationale: input.rationale ?? "",
            proposedBy: "user",
          },
          rules: input.rules ?? [],
        });
        locked = [...locked, decision];
        return ok(decision);
      },
      inboxList: () => ok({ cards: [] }),
      directionContextPreview: () => ok(directionPreviewFixture()),
    });
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <ResearchCompass projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    await userEvent.click(screen.getByRole("button", { name: "고정한 결정 1건" }));
    await userEvent.type(screen.getByRole("textbox", { name: "무엇을 정했나요" }), "시드 수");
    await userEvent.type(screen.getByRole("textbox", { name: "정한 답" }), "조건당 10시드");
    await userEvent.click(screen.getByRole("button", { name: "규칙 추가" }));
    await userEvent.click(screen.getByRole("combobox", { name: "규칙 종류 1" }));
    await userEvent.click(screen.getByRole("option", { name: "고정할 실행 인자" }));
    await userEvent.type(screen.getByRole("textbox", { name: "인자 (예: --seed)" }), "--seeds");
    await userEvent.type(screen.getByRole("textbox", { name: "값" }), "10");
    await userEvent.click(screen.getByRole("button", { name: "고정", exact: true }));
    await vi.waitFor(() =>
      expect(fake.inputsOf("decisionLock")).toEqual([
        {
          projectId: PROJECT_ID,
          question: "시드 수",
          label: "조건당 10시드",
          rules: [{ kind: "parameter", flag: "--seeds", equals: "10" }],
        },
      ]),
    );
    await expect.element(screen.getByRole("button", { name: "고정한 결정 2건" })).toBeVisible();
  });

  it("shows a permission failure apart from a research failure", async () => {
    using _locale = setup();
    const fake = createFakeResearch({
      compassGet: () => ({
        ok: false,
        failure: {
          kind: "authorization",
          message: "requires orchestration:read",
          scope: "orchestration:read",
        },
      }),
    });
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <ResearchCompass projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    const alert = screen.getByRole("alert");
    await expect.element(alert).toHaveAttribute("data-failure", "authorization");
    await expectTextIn(alert, "이 연결에는 이 작업 권한이 없어요");
  });

  it("switches its copy to English", async () => {
    using _locale = setup();
    const fake = createFakeResearch({ compassGet: () => ok(compassFixture()) });
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <ResearchCompass projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    await expect.element(screen.getByRole("button", { name: "목표 편집" })).toBeVisible();
    using _english = researchLocaleScope("en");
    await expect.element(screen.getByRole("button", { name: "Edit goal" })).toBeVisible();
  });
});
