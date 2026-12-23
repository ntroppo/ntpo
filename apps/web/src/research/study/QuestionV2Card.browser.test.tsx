import type { ResearchQuestionV2 } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import "~/index.css";
import { createFakeResearch, deferred, ok, PROJECT_ID } from "../fixtures.testkit";
import { ResearchHarness, researchLocaleScope } from "../harness.testkit";
import { QuestionV2Card } from "./QuestionV2Card";
import { localTarget, studyStateFixture } from "../shell/researchBoard.testkit";

function questionFixture(count: 2 | 4 = 4): ResearchQuestionV2 {
  const allOptions = [
    {
      id: "o1",
      label: "표준 로컬 비교 실행",
      rationale: "기준선과 실험 조건을 로컬에서 실행해요.",
      resourceImpact: "30 cpu_ms",
      uncertainty: "초기 1회 실행",
      recommended: true,
      evidenceRef: null,
      purpose: "exploration" as const,
      amount: 30,
      targetId: "local-machine",
      commandOverride: null,
      conditionLabel: "standard",
    },
    {
      id: "o2",
      label: "최소 점검 실행",
      rationale: "소량 예산으로 지표 형식을 확인해요.",
      resourceImpact: "15 cpu_ms",
      uncertainty: "후속 확인 필요",
      recommended: false,
      evidenceRef: null,
      purpose: "exploration" as const,
      amount: 15,
      targetId: "local-machine",
      commandOverride: null,
      conditionLabel: "minimal",
    },
    {
      id: "o3",
      label: "SSH 대상 실행",
      rationale: "SSH 루프백 대상에서 백그라운드로 실행해요.",
      resourceImpact: "30 cpu_ms",
      uncertainty: "원격 지연 가능",
      recommended: false,
      evidenceRef: null,
      purpose: "exploration" as const,
      amount: 30,
      targetId: "ssh-loopback",
      commandOverride: null,
      conditionLabel: "ssh",
    },
    {
      id: "o4",
      label: "확장 탐색 실행",
      rationale: "후속 조건까지 함께 확인해요.",
      resourceImpact: "45 cpu_ms",
      uncertainty: "예산 45% 사용",
      recommended: false,
      evidenceRef: null,
      purpose: "exploration" as const,
      amount: 45,
      targetId: "local-machine",
      commandOverride: null,
      conditionLabel: "extended",
    },
  ];
  return {
    id: "q2_1",
    studyId: "study_1",
    projectId: PROJECT_ID,
    authorityId: "auth_1",
    kind: "plan_approval",
    question: "이 연구 계획으로 실행을 시작할까요?",
    summary: "앱 예산 한도 100 cpu_ms 안에서 실행해요.",
    options: allOptions.slice(0, count),
    status: "open",
    chosenOptionId: null,
    freeTextAnswer: null,
    challengeId: null,
    proposalDigest: null,
    grantId: null,
    reservedAmount: null,
    createdAt: 1000,
    updatedAt: 1000,
  };
}

it("renders 2-4 choices, prevents double-submit on confirm, and supports hold/decline/free-text", async () => {
  using _locale = researchLocaleScope("ko");
  const q = questionFixture(4);
  const gate = deferred<void>();
  let confirmCount = 0;
  const fake = createFakeResearch({
    questionV2Answer: async (input) => {
      await gate.promise;
      if (input.action === "confirm") confirmCount += 1;
      return ok({
        question: {
          ...q,
          status:
            input.action === "confirm"
              ? "confirmed"
              : input.action === "decline"
                ? "declined"
                : "hold",
          chosenOptionId: input.optionId ?? null,
          reservedAmount: input.action === "confirm" ? 45 : null,
        },
        alreadyApplied: false,
        grantId: input.action === "confirm" ? "grant_1" : null,
        reservedAmount: input.action === "confirm" ? 45 : null,
        followUpQuestion: null,
        run: null,
      });
    },
  });

  await using screen = await render(
    <ResearchHarness fake={fake}>
      <QuestionV2Card
        projectId={PROJECT_ID}
        question={q}
        budgetUnit="cpu_ms"
        onChanged={async () => undefined}
      />
    </ResearchHarness>,
  );

  await expect.element(screen.getByText("앱 예산 한도, 물리적 제한 아님")).not.toBeInTheDocument();
  const summary = screen.getByText("앱 예산 한도 CPU 시간 100 ms 안에서 실행해요.");
  const reservation = screen.getByText("CPU 시간 30 ms", { exact: true });
  await expect.element(summary).not.toBeVisible();
  await expect.element(reservation).not.toBeVisible();
  await screen.getByText("실행 상세").click();
  await expect.element(summary).toBeVisible();
  await expect.element(reservation).toBeVisible();
  const radios = screen.getByRole("radio").all();
  expect(radios).toHaveLength(4);

  radios[0]!.element().focus();
  await userEvent.keyboard("4");
  await expect.element(radios[3]!).toHaveAttribute("aria-checked", "true");

  expect(fake.inputsOf("questionV2Answer")).toHaveLength(0);
  const confirmBtn = screen.getByRole("button", { name: "실행 승인" });
  await confirmBtn.click();
  await confirmBtn.click({ force: true });
  gate.resolve();

  await vi.waitFor(() => expect(confirmCount).toBe(1));
  expect(fake.inputsOf("questionV2Answer")[0]?.optionId).toBe("o4");
  expect(fake.inputsOf("questionV2Answer")[0]?.idempotencyKey).toBeTruthy();

  const q2 = questionFixture(2);
  const holdRes = createFakeResearch({
    questionV2Answer: async (input) =>
      ok({
        question: {
          ...q2,
          status:
            input.action === "decline"
              ? "declined"
              : input.action === "hold"
                ? "hold"
                : "superseded",
          freeTextAnswer: input.freeText ?? null,
        },
        alreadyApplied: false,
        grantId: null,
        reservedAmount: null,
        followUpQuestion: null,
        run: null,
      }),
  });
  await using screen2 = await render(
    <ResearchHarness fake={holdRes}>
      <QuestionV2Card
        projectId={PROJECT_ID}
        question={q2}
        budgetUnit="cpu_ms"
        onChanged={async () => undefined}
      />
    </ResearchHarness>,
  );
  expect(screen2.getByRole("radio").all()).toHaveLength(2);
  screen2
    .getByRole("radio", { name: /표준 로컬 비교 실행/ })
    .element()
    .focus();
  await userEvent.keyboard("h");
  await screen2.getByRole("button", { name: "수정 요청" }).click();
  await screen2.getByLabelText("직접 답변으로 계획 조정").fill("샘플 수 조정");
  await screen2.getByRole("button", { name: "요청 보내기" }).click();
  await screen2.getByRole("button", { name: "승인 더보기" }).click();
  await page.getByRole("menuitem", { name: "거절" }).click();
  expect(holdRes.inputsOf("questionV2Answer").map((x) => x.action)).toEqual([
    "hold",
    "free_text",
    "decline",
  ]);
});

it.each([
  [
    "cpu_ms",
    "CPU 시간은 측정값이에요. 사용 예산은 CPU 시간과 예약액 중 작은 값만 차감해요. CPU 예약을 초과해도 남은 예산이 있을 수 있어요.",
  ],
  [
    "usd_micros",
    "CPU 시간(ms)은 측정값이며 예약·사용·남은 예산(usd_micros)은 통화 회계 값이에요. CPU 시간을 통화로 환산하지 않아요. 실행 종료 시 예약액을 전액 사용 처리하며, 통화 예산에는 예약 초과가 아닌 잔액 소진만 있어요.",
  ],
  [
    "eur_micros",
    "CPU 시간(ms)은 측정값이며 예약·사용·남은 예산(eur_micros)은 통화 회계 값이에요. CPU 시간을 통화로 환산하지 않아요. 실행 종료 시 예약액을 전액 사용 처리하며, 통화 예산에는 예약 초과가 아닌 잔액 소진만 있어요.",
  ],
] as const)("distinguishes reservation and balance accounting for %s", async (unit, notice) => {
  using _locale = researchLocaleScope("ko");
  const q = {
    ...questionFixture(2),
    kind: "budget_overrun" as const,
    question: "앱 예산 한도에 닿았어요. 어떻게 할까요?",
    options: questionFixture(2).options.map((option, index) =>
      index === 0
        ? {
            ...option,
            purpose: "replication" as const,
            rationale:
              "예약을 넘었거나 남은 예산이 부족해요. 남은 예산만 써서 같은 조건을 다시 측정해요.",
          }
        : option,
    ),
    summary: `CPU 시간 200 ms · 예약 90 ${unit}, 남은 예산 210 ${unit}. 한도를 넘는 실행은 묻지 않고 진행하지 않아요.`,
  };
  const fake = createFakeResearch({});
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <QuestionV2Card
        projectId={PROJECT_ID}
        question={q}
        budgetUnit={unit}
        onChanged={async () => undefined}
      />
    </ResearchHarness>,
  );
  await expect
    .element(screen.getByText("실행 예약 또는 남은 예산을 확인해 주세요. 어떻게 할까요?"))
    .toBeVisible();
  await expect.element(screen.getByText(q.summary)).toBeVisible();
  await expect.element(screen.getByText(notice)).toBeVisible();
  if (unit === "cpu_ms") {
    await expect
      .element(
        screen.getByText(
          "표시된 예약으로 같은 조건을 다시 측정해요. CPU 예약을 넘으면 나머지 단계는 건너뛰어요.",
        ),
      )
      .toBeVisible();
    await expect.element(screen.getByText(q.options[0]!.rationale)).not.toBeInTheDocument();
  }
  await expect.element(screen.getByText("앱 예산 한도, 물리적 제한 아님")).not.toBeInTheDocument();
  await expect.element(screen.getByText(q.question)).not.toBeInTheDocument();
});

it.each([
  ["usd_micros", "USD"],
  ["eur_micros", "EUR"],
] as const)(
  "shows the exact plan cost in %s before approving or choosing a no-cost alternative",
  async (unit, currency) => {
    using _locale = researchLocaleScope("en");
    const q = questionFixture(2);
    const fake = createFakeResearch({});
    const question = {
      ...q,
      summary: `Limit: 1000001 ${unit} (app budget only)`,
      options: q.options.map((option, index) =>
        index === 0
          ? { ...option, amount: 1, resourceImpact: `1 ${unit} reserved` }
          : { ...option, amount: 0, resourceImpact: "No reservation" },
      ),
    };
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <QuestionV2Card
          projectId={PROJECT_ID}
          question={question}
          budgetUnit={unit}
          onChanged={async () => undefined}
        />
      </ResearchHarness>,
    );
    const limit = screen.getByText(`Limit: 1.000001 ${currency} (app budget only)`);
    await expect.element(limit).not.toBeVisible();
    await expect
      .element(screen.getByRole("radiogroup").getByText(`0.000001 ${currency} reserved`))
      .toBeVisible();
    await screen.getByText("Execution details").click();
    await expect.element(limit).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Approve run" })).toBeVisible();
    await screen.getByRole("radio", { name: /No reservation/ }).click();
    await expect.element(screen.getByRole("button", { name: "Confirm choice" })).toBeVisible();
    expect(fake.inputsOf("questionV2Answer")).toHaveLength(0);
  },
);

it("labels a confirmed reservation with its exact budget unit", async () => {
  using _locale = researchLocaleScope("ko");
  const q = {
    ...questionFixture(2),
    status: "confirmed" as const,
    chosenOptionId: "o1",
    reservedAmount: 1,
  };
  const fake = createFakeResearch({});
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <QuestionV2Card
        projectId={PROJECT_ID}
        question={q}
        budgetUnit="usd_micros"
        onChanged={async () => undefined}
      />
    </ResearchHarness>,
  );
  await expect
    .element(
      screen.getByText("승인 확정됨 · 예약 완료 · 표준 로컬 비교 실행 (1 usd_micros)", {
        exact: true,
      }),
    )
    .toBeVisible();
});

it.each(["ko", "en"] as const)(
  "keeps the %s answer input readable in a narrow decision panel",
  async (locale) => {
    using _locale = researchLocaleScope(locale);
    const container = document.createElement("div");
    const fake = createFakeResearch({});
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <div style={{ width: 300 }}>
          <QuestionV2Card
            projectId={PROJECT_ID}
            question={questionFixture(2)}
            budgetUnit="cpu_ms"
            onChanged={async () => undefined}
          />
        </div>
      </ResearchHarness>,
      { container },
    );
    expect(screen.getByRole("textbox").query()).toBeNull();
    await screen
      .getByRole("button", { name: locale === "ko" ? "수정 요청" : "Request changes" })
      .click();
    await expect.element(screen.getByRole("textbox")).toHaveFocus();
    const input = screen.getByRole("textbox").element();
    const submit = screen.getByTestId("v2-free-text-submit").element();
    expect(input.getBoundingClientRect().width).toBeGreaterThan(250);
    expect(submit.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      input.getBoundingClientRect().bottom,
    );
    expect(getComputedStyle(input).textOverflow).toBe("ellipsis");
    if (locale === "ko") {
      expect(getComputedStyle(screen.getByRole("heading").element()).wordBreak).toBe("keep-all");
    }
    await screen.getByRole("textbox").fill("sample 200");
    await screen.getByTestId("v2-free-text-submit").click();
    expect(fake.inputsOf("questionV2Answer")[0]?.freeText).toBe("sample 200");
  },
);

it("refreshes saved state after confirmation failure and explains the existing new-setup path", async () => {
  using _locale = researchLocaleScope("en");
  const fake = createFakeResearch({
    questionV2Answer: () => ({
      ok: false,
      failure: {
        kind: "research",
        reason: "storage",
        message: "Confirmation could not be completed",
      },
    }),
  });
  const onChanged = vi.fn(async () => undefined);
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <QuestionV2Card
        projectId={PROJECT_ID}
        question={questionFixture()}
        budgetUnit="cpu_ms"
        onChanged={onChanged}
      />
    </ResearchHarness>,
  );
  await screen.getByTestId("v2-confirm").click();
  await expect.element(screen.getByRole("alert")).toBeVisible();
  expect(onChanged).toHaveBeenCalledOnce();
  await expect
    .element(
      screen.getByText(
        "Check the saved state before retrying, or use New study setup. Existing reservations are kept.",
      ),
    )
    .toBeVisible();
});

it("reuses the receipt key when a lost response is retried on the other surface", async () => {
  const fake = createFakeResearch({
    questionV2Answer: () => ({
      ok: false,
      failure: { kind: "research", reason: "storage", message: "response unavailable" },
    }),
  });
  const shared = {
    projectId: PROJECT_ID,
    question: questionFixture(),
    budgetUnit: "cpu_ms" as const,
    onChanged: async () => {},
    scope: "retry",
  };
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <QuestionV2Card {...shared} inline />
      <QuestionV2Card {...shared} />
    </ResearchHarness>,
  );
  const buttons = screen.getByTestId("v2-confirm").all();
  await buttons[0]!.click();
  await expect.element(buttons[1]!).toHaveAttribute("aria-disabled", "false");
  await buttons[1]!.click();
  const calls = fake.inputsOf("questionV2Answer");
  expect(calls).toHaveLength(2);
  expect(calls[0]?.idempotencyKey).toBe(calls[1]?.idempotencyKey);
});

it.each(["ko", "en"] as const)(
  "shows exact %s limits without exposing commands or sending an approval",
  async (locale) => {
    using _locale = researchLocaleScope(locale);
    const ko = locale === "ko";
    const state = studyStateFixture();
    if (!state.study) throw new Error("Missing study fixture");
    const fake = createFakeResearch({});
    const baselineCommand = "node bench.mjs --cache=off";
    const experimentCommand = "node bench.mjs --cache=on";
    const followUpCommand = "node bench.mjs --cache=warm\nnode verify.mjs";
    const study = {
      ...state.study,
      baselineCommand,
      experimentCommand,
      followUpCommand,
      samples: 3,
      budgetCeiling: 60_000,
    };
    const source = questionFixture(2);
    const question = {
      ...source,
      summary: "60000 cpu_ms",
      options: source.options.map((option, index) =>
        index === 0
          ? { ...option, amount: 18_000, resourceImpact: "18000 cpu_ms" }
          : {
              ...option,
              amount: 9_001,
              resourceImpact: "9001 cpu_ms",
              commandOverride: followUpCommand,
            },
      ),
    };
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <div style={{ width: ko ? 320 : 896 }}>
          <QuestionV2Card
            projectId={PROJECT_ID}
            inline={ko}
            question={question}
            studyState={{ ...state, study, targets: [localTarget] }}
            budgetUnit="cpu_ms"
            onChanged={async () => undefined}
          />
        </div>
      </ResearchHarness>,
    );
    const conditions = screen.getByRole("group", {
      name: ko ? "실행 조건" : "Execution conditions",
    });
    const reservation = conditions.getByText(
      ko ? "CPU 시간 18초 / 60초" : "18 s of CPU time / 60 s",
    );
    await expect.element(reservation).not.toBeVisible();
    const commands = () => conditions.element().querySelectorAll("pre").length;
    expect(commands()).toBe(0);
    expect(conditions.element().textContent).not.toContain(baselineCommand);
    await conditions.getByText(ko ? "실행 상세" : "Execution details").click();
    await expect.element(reservation).toBeVisible();
    await screen.getByRole("radio", { name: /최소 점검/ }).click();
    await expect
      .element(
        conditions.getByText(ko ? "CPU 시간 9,001 ms / 60초" : "9,001 ms of CPU time / 60 s"),
      )
      .toBeVisible();
    await expect
      .element(
        conditions.getByText(ko ? /기존과 다른 비교 조건/ : /different comparison condition/),
      )
      .toBeVisible();
    expect(commands()).toBe(0);
    const panel = conditions.element();
    expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
    expect(fake.inputsOf("questionV2Answer")).toHaveLength(0);
  },
);
