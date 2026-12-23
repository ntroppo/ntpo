import "~/index.css";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { ALL_ALLOWED, createFakeResearch, deferred, PROJECT_ID } from "../fixtures.testkit";
import { ResearchHarness, researchLocaleScope } from "../harness.testkit";
import { studyStateFixture } from "../shell/researchBoard.testkit";
import { QuestionV2Card } from "./QuestionV2Card";

const plan = {
  projectId: PROJECT_ID,
  question: studyStateFixture().questions[0]!,
  budgetUnit: "cpu_ms" as const,
  onChanged: async () => undefined,
};

it("shares an amendment across both views while keeping focus, composition and retries local", async () => {
  using _locale = researchLocaleScope("ko");
  const gate = deferred<void>();
  const fake = createFakeResearch({
    questionV2Answer: async () => {
      await gate.promise;
      return { ok: false, failure: { kind: "unavailable", message: "Offline" } };
    },
  });
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <QuestionV2Card {...plan} scope="shared" inline />
      <QuestionV2Card {...plan} scope="shared" />
    </ResearchHarness>,
  );
  const request = screen.getByRole("button", { name: "수정 요청" });
  const edit = screen.getByRole("textbox");
  const send = screen.getByRole("button", { name: "요청 보내기" });
  const first = request.all()[0]!;
  const second = request.all()[1]!;
  await first.click();
  const inline = edit.all()[0]!;
  const full = edit.all()[1]!;
  await expect.element(inline).toHaveFocus();
  await inline.fill("  측정 횟수를 5회로 바꿔 주세요  ");
  await expect.element(full).toHaveValue("  측정 횟수를 5회로 바꿔 주세요  ");
  inline
    .element()
    .dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true }),
    );
  await expect.element(screen.getByTestId("v2-confirm").all()[1]!).toBeDisabled();
  screen.getByRole("radio").all()[0]!.element().focus();
  await userEvent.keyboard("{Enter}");
  expect(fake.inputsOf("questionV2Answer")).toHaveLength(0);

  await second.click();
  await expect.element(full).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(second).toHaveFocus();
  expect(edit.all()).toHaveLength(0);
  await second.click();
  await expect.element(edit.all()[1]!).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(send.all()[0]!).toBeDisabled();
  await send.all()[0]!.click({ force: true });
  gate.resolve();
  await expect.element(send.all()[1]!).toBeEnabled();
  await expect.element(edit.all()[1]!).toHaveValue("  측정 횟수를 5회로 바꿔 주세요  ");
  expect(fake.inputsOf("questionV2Answer")).toMatchObject([
    { action: "free_text", freeText: "측정 횟수를 5회로 바꿔 주세요" },
  ]);
});

it("keeps keyboard menu activation separate from run approval", async () => {
  using _locale = researchLocaleScope("ko");
  const fake = createFakeResearch({});
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <QuestionV2Card {...plan} />
    </ResearchHarness>,
  );
  const more = screen.getByRole("button", { name: "승인 더보기" });
  more.element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("menuitem", { name: "보류" })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(more).toHaveFocus();
  expect(fake.inputsOf("questionV2Answer")).toHaveLength(0);
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("menuitem", { name: "보류" })).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(fake.inputsOf("questionV2Answer")).toMatchObject([{ action: "hold" }]);
});

it("keeps approval actions disabled for a read-only viewer, including shortcuts", async () => {
  using _locale = researchLocaleScope("en");
  const fake = createFakeResearch({});
  await using screen = await render(
    <ResearchHarness fake={fake} permissions={{ ...ALL_ALLOWED, questionV2Answer: false }}>
      <QuestionV2Card {...plan} />
    </ResearchHarness>,
  );
  for (const name of ["More approval actions", "Request changes", "Approve run"]) {
    await expect.element(screen.getByRole("button", { name })).toBeDisabled();
  }
  screen.getByRole("radio").all()[0]!.element().focus();
  await userEvent.keyboard("h{Enter}");
  expect(fake.inputsOf("questionV2Answer")).toHaveLength(0);
});
