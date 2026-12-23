import {
  EnvironmentId,
  RuntimeRequestId,
  type ProviderApprovalOption,
  type ProviderApprovalResponseDecision,
} from "@ntpo/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { ComposerPendingApprovalActions } from "~/components/chat/ComposerPendingApprovalActions";
import { render } from "../../../test/render";
import {
  compassFixture,
  createFakeResearch,
  gateCheckFixture,
  ok,
  PROJECT_ID,
  THREAD_ID,
} from "../fixtures.testkit";
import { expectTextIn, ResearchHarness, researchLocaleScope } from "../harness.testkit";
import { ApprovalGatePanel } from "./ApprovalGatePanel";

let nextRequest = 0;
const ENVIRONMENT_ID = EnvironmentId.make("local");

function setup(
  verdict: "conflict" | "unverified" | null,
  options?: ReadonlyArray<ProviderApprovalOption>,
) {
  nextRequest += 1;
  const requestId = RuntimeRequestId.make(`native-${nextRequest}`);
  let check =
    verdict === null
      ? null
      : gateCheckFixture(verdict === "conflict" ? {} : { verdict, findings: [] });
  const fake = createFakeResearch({
    approvalGateGet: () => ok(check),
    compassGet: () => ok(compassFixture()),
    gateOverrideRequest: () => {
      check = gateCheckFixture({
        state: "awaiting_second_confirmation",
        confirmationId: "rconfirm_9",
        overrideRequestedAt: "2026-12-05T03:00:00.000Z",
      });
      return ok(check);
    },
    gateOverrideConfirm: (input) => {
      check = gateCheckFixture({
        state: "overridden",
        confirmationId: "rconfirm_9",
        override: { confirmedAt: "2026-12-05T03:01:00.000Z", reason: input.reason },
      });
      return ok(check);
    },
  });
  const decisions: ProviderApprovalResponseDecision[] = [];
  const ui = (
    <ResearchHarness fake={fake}>
      <ApprovalGatePanel
        environmentId={ENVIRONMENT_ID}
        projectId={PROJECT_ID}
        threadId={THREAD_ID}
        requestId={requestId}
        controls="status"
      />
      <div className="mt-2 flex gap-2">
        <ComposerPendingApprovalActions
          scope={{ environmentId: ENVIRONMENT_ID, threadId: THREAD_ID, requestId }}
          isResponding={false}
          canRespond
          options={options}
          onRespondToApproval={async (_id, decision) => {
            decisions.push(decision);
          }}
        />
      </div>
    </ResearchHarness>
  );
  return { ui, decisions };
}

describe("native approval gate wiring", () => {
  it("validates and records an override without submitting the surrounding chat composer", async () => {
    using _locale = researchLocaleScope("ko");
    const { ui } = setup("conflict");
    const submitMessage = vi.fn();
    await using screen = await render(
      <form
        data-chat-composer-form="true"
        onSubmit={(event) => {
          event.preventDefault();
          submitMessage();
        }}
      >
        {ui}
      </form>,
    );
    await userEvent.click(screen.getByRole("button", { name: "충돌을 알고도 허용하기" }));
    const confirm = screen.getByRole("button", { name: "이유를 남기고 허용 잠금 풀기" });
    await userEvent.click(confirm);
    await expect.element(screen.getByRole("alert")).toHaveTextContent("이유를 적어 주세요.");
    expect(submitMessage).not.toHaveBeenCalled();
    await userEvent.type(
      screen.getByRole("textbox", { name: "허용 이유" }),
      "Reviewed the operation",
    );
    await userEvent.click(confirm);
    await expect
      .element(screen.getByRole("button", { name: "Approve", exact: true }))
      .toBeEnabled();
    expect(submitMessage).not.toHaveBeenCalled();
  });

  it("blocks the native Approve button on a conflict until the reasoned override, keeping Decline", async () => {
    using _locale = researchLocaleScope("ko");
    const { ui, decisions } = setup("conflict");
    await using screen = await render(ui);
    const approve = screen.getByRole("button", { name: "Approve", exact: true });
    const decline = screen.getByRole("button", { name: "Decline", exact: true });
    await expect.element(screen.getByTestId("gate-verdict")).toHaveTextContent("충돌");
    await expect.element(approve).toBeDisabled();
    await expect.element(decline).toBeEnabled();
    await expect.element(screen.getByTestId("gate-allow")).not.toBeVisible();

    await userEvent.click(screen.getByRole("button", { name: "충돌을 알고도 허용하기" }));
    await userEvent.type(screen.getByRole("textbox", { name: "허용 이유" }), "별도 비교 실험");
    await userEvent.click(screen.getByRole("button", { name: "이유를 남기고 허용 잠금 풀기" }));
    await expectTextIn(screen.getByRole("region", { name: "방향 확인" }), "허용 잠금을 풀었어요");
    await expect.element(approve).toBeEnabled();

    approve.element().focus();
    await userEvent.keyboard("2");
    await userEvent.keyboard("1");
    expect(decisions).toEqual(["decline", "accept"]);
  });

  it("labels a missing check 미확인 and leaves the native buttons alone", async () => {
    using _locale = researchLocaleScope("ko");
    const { ui, decisions } = setup(null);
    await using screen = await render(ui);
    await expect.element(screen.getByTestId("gate-verdict")).toHaveTextContent("미확인");
    const approve = screen.getByRole("button", { name: "Approve", exact: true });
    await expect.element(approve).toBeEnabled();
    await userEvent.click(approve);
    expect(decisions).toEqual(["accept"]);
  });

  it("labels an unverified check 미확인 without blocking Allow", async () => {
    using _locale = researchLocaleScope("ko");
    const { ui } = setup("unverified");
    await using screen = await render(ui);
    await expect.element(screen.getByTestId("gate-verdict")).toHaveTextContent("미확인");
    await expect
      .element(screen.getByRole("button", { name: "Approve", exact: true }))
      .toBeEnabled();
  });

  it("offers only single-operation Approve and Decline when the provider also offers session-wide grants", async () => {
    using _locale = researchLocaleScope("ko");
    const { ui, decisions } = setup(null, [
      { decision: "cancel", label: "Cancel" },
      { decision: "decline", label: "Decline" },
      { decision: "acceptForSession", label: "Always allow this session" },
      { decision: "acceptAlways", label: "Always allow" },
      { decision: "accept", label: "Approve" },
    ]);
    await using screen = await render(ui);
    const approve = screen.getByRole("button", { name: "Approve", exact: true });
    await expect.element(approve).toBeEnabled();
    expect(
      Array.from(document.querySelectorAll("[data-approval-decision]"), (element) =>
        element.getAttribute("data-approval-decision"),
      ),
    ).toEqual(["decline", "accept"]);
    await expect
      .element(screen.getByRole("button", { name: "More approval options" }))
      .not.toBeInTheDocument();
    await expect.element(screen.getByRole("menuitem")).not.toBeInTheDocument();
    await expect.element(screen.getByText("Always allow this session")).not.toBeInTheDocument();
    await expect.element(screen.getByText("Always allow", { exact: true })).not.toBeInTheDocument();

    approve.element().focus();
    await userEvent.keyboard("3");
    await userEvent.keyboard("2");
    await userEvent.keyboard("1");
    await userEvent.click(approve);
    expect(decisions).toEqual(["decline", "accept", "accept"]);
  });
});
