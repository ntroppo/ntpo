import { EnvironmentId, type ResearchApprovalChoice } from "@ntpo/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import {
  compassFixture,
  createFakeResearch,
  gateCheckFixture,
  ok,
  PROJECT_ID,
  researchFails,
  THREAD_ID,
} from "../fixtures.testkit";
import { expectTextIn, ResearchHarness, researchLocaleScope } from "../harness.testkit";
import { ApprovalGatePanel } from "./ApprovalGatePanel";

const REQUEST_ID = "req-native-1" as never;

async function mountGate(fake: ReturnType<typeof createFakeResearch>) {
  const choices: ResearchApprovalChoice[] = [];
  const screen = await render(
    <ResearchHarness fake={fake}>
      <ApprovalGatePanel
        environmentId={EnvironmentId.make("local")}
        projectId={PROJECT_ID}
        threadId={THREAD_ID}
        requestId={REQUEST_ID}
        onRespond={(choice) => choices.push(choice)}
      />
    </ResearchHarness>,
  );
  return { screen, choices };
}

const setup = () => researchLocaleScope("ko");

describe("native approval gate panel", () => {
  it("shows 미확인 for a request with no check and still allows both answers", async () => {
    using _locale = setup();
    const fake = createFakeResearch({
      approvalGateGet: () => ok(null),
      compassGet: () => ok(compassFixture()),
    });
    const { screen, choices } = await mountGate(fake);
    await using _screen = screen;
    await expect.element(screen.getByTestId("gate-verdict")).toHaveTextContent("미확인");
    expect(fake.inputsOf("approvalGateGet")).toEqual([
      { projectId: PROJECT_ID, threadId: THREAD_ID, requestId: REQUEST_ID },
    ]);
    screen.getByRole("region", { name: "방향 확인" }).element().focus();
    await userEvent.keyboard("1");
    await userEvent.keyboard("2");
    expect(choices).toEqual(["allow", "deny"]);
  });

  it("shows each finding's basis and the decision it concerns", async () => {
    using _locale = setup();
    const fake = createFakeResearch({
      approvalGateGet: () =>
        ok(
          gateCheckFixture({
            verdict: "unverified",
            findings: [
              {
                decisionId: "rd_dataset",
                ruleIndex: null,
                result: "unverified",
                basis: "statement",
                detail: "",
              },
            ],
          }),
        ),
      compassGet: () => ok(compassFixture()),
    });
    const { screen } = await mountGate(fake);
    await using _screen = screen;
    await expect.element(screen.getByTestId("gate-verdict")).toHaveTextContent("미확인");
    await expectTextIn(
      screen.getByRole("list", { name: "관련 결정" }),
      "서술형 결정이라 자동 확인 불가",
    );
    await expectTextIn(screen.getByRole("list", { name: "관련 결정" }), "데이터셋 v2 고정");
  });

  it("blocks Allow on a conflict until the reasoned two-step override, while Deny stays open", async () => {
    using _locale = setup();
    let check = gateCheckFixture();
    const fake = createFakeResearch({
      approvalGateGet: () => ok(check),
      compassGet: () => ok(compassFixture()),
      gateOverrideRequest: () => {
        check = gateCheckFixture({
          state: "awaiting_second_confirmation",
          confirmationId: "rconfirm_1",
          overrideRequestedAt: "2026-12-05T03:00:00.000Z",
        });
        return ok(check);
      },
      gateOverrideConfirm: (input) => {
        check = gateCheckFixture({
          state: "overridden",
          confirmationId: "rconfirm_1",
          override: { confirmedAt: "2026-12-05T03:01:00.000Z", reason: input.reason },
        });
        return ok(check);
      },
    });
    const { screen, choices } = await mountGate(fake);
    await using _screen = screen;
    await expect.element(screen.getByTestId("gate-verdict")).toHaveTextContent("충돌");
    await expect.element(screen.getByTestId("gate-allow")).toHaveAttribute("aria-disabled", "true");
    screen.getByRole("region", { name: "방향 확인" }).element().focus();
    await userEvent.keyboard("1");
    expect(choices).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "충돌을 알고도 허용하기" }));
    await vi.waitFor(() =>
      expect(fake.inputsOf("gateOverrideRequest")).toEqual([
        {
          checkId: "rgate_one",
          approval: { projectId: PROJECT_ID, threadId: THREAD_ID, requestId: REQUEST_ID },
        },
      ]),
    );
    await expect.element(screen.getByTestId("gate-allow")).toHaveAttribute("aria-disabled", "true");
    const reason = screen.getByRole("textbox", { name: "허용 이유" });
    await userEvent.type(reason, "   ");
    await userEvent.click(screen.getByRole("button", { name: "이유를 남기고 허용 잠금 풀기" }));
    await expect.element(screen.getByText("이유를 적어 주세요.")).toBeVisible();
    expect(fake.inputsOf("gateOverrideConfirm")).toEqual([]);

    await userEvent.type(reason, " v3는 별도 비교 실험이라 괜찮음 ");
    await userEvent.click(screen.getByRole("button", { name: "이유를 남기고 허용 잠금 풀기" }));
    await vi.waitFor(() =>
      expect(fake.inputsOf("gateOverrideConfirm")).toEqual([
        {
          checkId: "rgate_one",
          approval: { projectId: PROJECT_ID, threadId: THREAD_ID, requestId: REQUEST_ID },
          confirmationId: "rconfirm_1",
          reason: "v3는 별도 비교 실험이라 괜찮음",
        },
      ]),
    );
    await expect
      .element(screen.getByTestId("gate-allow"))
      .toHaveAttribute("aria-disabled", "false");
    await vi.waitFor(() => expect(document.activeElement).not.toBe(document.body));
    await userEvent.click(screen.getByTestId("gate-deny"));
    await userEvent.click(screen.getByTestId("gate-allow"));
    expect(choices).toEqual(["deny", "allow"]);
  });

  it("re-reads the gate when an override is refused as stale", async () => {
    using _locale = setup();
    const fake = createFakeResearch({
      approvalGateGet: () => ok(gateCheckFixture()),
      compassGet: () => ok(compassFixture()),
      gateOverrideRequest: () => researchFails("state_conflict", "check is stale"),
    });
    const { screen } = await mountGate(fake);
    await using _screen = screen;
    await userEvent.click(screen.getByRole("button", { name: "충돌을 알고도 허용하기" }));
    await expect
      .element(screen.getByRole("alert"))
      .toHaveAttribute("data-failure", "state_conflict");
    await vi.waitFor(() => expect(fake.inputsOf("approvalGateGet")).toHaveLength(2));
  });
});
