import type { ResearchDecisionCard } from "@ntpo/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import {
  agentCardFixture,
  cardFixture,
  compassFixture,
  createFakeResearch,
  decisionFixture,
  deferred,
  directionPreviewFixture,
  ok,
  PROJECT_ID,
  T2,
  THREAD_ID,
} from "../fixtures.testkit";
import { expectTextIn, ResearchHarness, researchLocaleScope } from "../harness.testkit";
import { AgentMessageDecision } from "./AgentMessageDecision";
import { DecisionInbox } from "./DecisionInbox";

function inboxStore(initial: ReadonlyArray<ResearchDecisionCard>) {
  let cards = [...initial];
  const decisions = [decisionFixture()];
  const fake = createFakeResearch({
    compassGet: () => ok(compassFixture({ lockedDecisions: decisions })),
    directionContextPreview: () => ok(directionPreviewFixture()),
    inboxList: (input) =>
      ok({ cards: cards.filter((card) => input.states?.includes(card.inbox) ?? true) }),
    inboxSetState: (input) => {
      cards = cards.map((card) =>
        card.id === input.cardId ? { ...card, inbox: input.state } : card,
      );
      return ok(cards.find((card) => card.id === input.cardId)!);
    },
    cardSelect: (input) => {
      const card = cards.find((entry) => entry.id === input.cardId)!;
      const option = card.options.find((entry) => entry.id === input.optionId)!;
      const decision = decisionFixture({
        id: "rd_new",
        cardId: card.id,
        question: card.question,
        choice: {
          optionId: option.id,
          label: option.label,
          rationale: "",
          proposedBy: card.author,
        },
        rules: input.rules ?? [],
      });
      decisions.push(decision);
      cards = cards.map((entry) =>
        entry.id === card.id
          ? { ...entry, status: "locked", inbox: "read", lockedDecisionId: decision.id }
          : entry,
      );
      return ok({ card: cards.find((entry) => entry.id === card.id)!, decision });
    },
    decisionWithdraw: (input) => {
      cards = cards.map((card) =>
        card.lockedDecisionId === input.decisionId
          ? { ...card, status: "open", inbox: "active", lockedDecisionId: null, updatedAt: T2 }
          : card,
      );
      return ok(decisionFixture({ id: input.decisionId, status: "withdrawn", withdrawnAt: T2 }));
    },
  });
  return fake;
}

const setup = () => researchLocaleScope("ko");

describe("decision inbox", () => {
  it("opens on the active tab and keeps hold and read separate", async () => {
    using _locale = setup();
    const fake = inboxStore([
      cardFixture(),
      cardFixture({ id: "rcard_held", question: "보류한 질문", inbox: "hold" }),
    ]);
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <DecisionInbox projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    await expect
      .element(screen.getByRole("tab", { name: "결정 대기" }))
      .toHaveAttribute("aria-selected", "true");
    await expect
      .element(screen.getByText("시드 확대 확인 실험을 어떻게 진행할까요?"))
      .toBeVisible();
    await expect.element(screen.getByText("보류한 질문")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "보류" }));
    await expect.element(screen.getByText("보류한 질문")).toBeVisible();
    await userEvent.click(screen.getByRole("tab", { name: "완료·읽음" }));
    await expect.element(screen.getByText("완료했거나 읽은 결정이 없어요.")).toBeVisible();
  });

  it("picks with 2, locks instantly with Enter, and keeps focus inside the inbox", async () => {
    using _locale = setup();
    const fake = inboxStore([cardFixture()]);
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <DecisionInbox projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    const radio = screen.getByRole("radio", { name: /T=4·6만 10시드로 축소 실행/u });
    await userEvent.click(screen.getByRole("radio", { name: /T=2·4·6 각 10시드로 확인/u }));
    await userEvent.keyboard("2");
    await expect.element(radio).toHaveAttribute("aria-checked", "true");
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() =>
      expect(fake.inputsOf("cardSelect")).toEqual([{ cardId: "rcard_seed", optionId: "o2" }]),
    );
    await vi.waitFor(() => {
      expect(document.activeElement).not.toBe(document.body);
      expect(screen.container.contains(document.activeElement)).toBe(true);
    });
    await userEvent.click(screen.getByRole("tab", { name: "완료·읽음" }));
    await expectTextIn(screen.getByRole("status"), "확정: T=4·6만 10시드로 축소 실행");
  });

  it("sends the user's lock rules with the choice", async () => {
    using _locale = setup();
    const fake = inboxStore([cardFixture()]);
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <DecisionInbox projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    await expect.element(screen.getByText("에이전트가 지킬 규칙 (선택)")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "규칙 추가" }));
    await screen.getByRole("textbox", { name: /자연어 규칙/u }).fill("표본 고정");
    await screen.getByRole("button", { name: "규칙 추가" }).click();
    await screen.getByRole("combobox", { name: "규칙 종류 2" }).click();
    await page.getByRole("option", { name: "보호할 경로" }).click();
    await userEvent.type(screen.getByRole("textbox", { name: "경로 패턴" }), "runs/**");
    await userEvent.click(screen.getByRole("radio", { name: /추가 실행 없이 T=4로 확정/u }));
    await userEvent.click(screen.getByTestId("confirm-choice"));
    await vi.waitFor(() =>
      expect(fake.inputsOf("cardSelect")).toEqual([
        {
          cardId: "rcard_seed",
          optionId: "o3",
          rules: [
            { kind: "statement", text: "표본 고정" },
            { kind: "protected_path", glob: "runs/**", forbid: ["write", "delete"] },
          ],
        },
      ]),
    );
  });

  it("asks for a pick before confirming and moves a card to hold with H", async () => {
    using _locale = setup();
    const fake = inboxStore([cardFixture()]);
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <DecisionInbox projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    screen
      .getByRole("region", { name: "시드 확대 확인 실험을 어떻게 진행할까요?" })
      .element()
      .focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(screen.getByText("먼저 선택지를 골라 주세요.")).toBeVisible();
    expect(fake.inputsOf("cardSelect")).toEqual([]);
    await userEvent.keyboard("h");
    await vi.waitFor(() =>
      expect(fake.inputsOf("inboxSetState")).toEqual([{ cardId: "rcard_seed", state: "hold" }]),
    );
    await expect.element(screen.getByText("지금 정할 것이 없어요.")).toBeVisible();
  });

  it("reopens a withdrawn decision's card at the top of active", async () => {
    using _locale = setup();
    const fake = inboxStore([
      cardFixture({ id: "rcard_other", question: "다른 질문" }),
      cardFixture({ status: "locked", inbox: "read", lockedDecisionId: "rd_dataset" }),
    ]);
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <DecisionInbox projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    await userEvent.click(screen.getByRole("tab", { name: "완료·읽음" }));
    await userEvent.click(screen.getByRole("button", { name: "고정 해제" }));
    await userEvent.click(page.getByTestId("withdraw-confirm"));
    await vi.waitFor(() =>
      expect(fake.inputsOf("decisionWithdraw")).toEqual([
        { decisionId: "rd_dataset", confirm: true },
      ]),
    );
    await userEvent.click(screen.getByRole("tab", { name: "결정 대기" }));
    await vi.waitFor(() => {
      const cards = [...screen.container.querySelectorAll("[data-card-id]")].map((node) =>
        node.getAttribute("data-card-id"),
      );
      expect(cards).toEqual(["rcard_seed", "rcard_other"]);
    });
  });

  it("marks agent proposals, user questions and locked decisions differently", async () => {
    using _locale = setup();
    const fake = inboxStore([agentCardFixture(), cardFixture({ id: "rcard_user", updatedAt: T2 })]);
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <DecisionInbox projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    await expect.element(screen.getByText("에이전트 제안").first()).toBeVisible();
    await expect.element(screen.getByText("직접 만든 질문")).toBeVisible();
    const kinds = [...screen.container.querySelectorAll("[data-record-kind]")].map((node) =>
      node.getAttribute("data-record-kind"),
    );
    expect(kinds.sort()).toEqual(["proposal", "user_card"]);
  });

  it("does not let a slow earlier list overwrite a newer one", async () => {
    using _locale = setup();
    const slow = deferred<ReturnType<typeof ok<{ cards: ReadonlyArray<ResearchDecisionCard> }>>>();
    let reads = 0;
    const fake = createFakeResearch({
      compassGet: () => ok(compassFixture()),
      directionContextPreview: () => ok(directionPreviewFixture()),
      inboxList: () => {
        reads += 1;
        return reads === 1 ? slow.promise : ok({ cards: [cardFixture({ question: "새 목록" })] });
      },
      cardCreate: (input) => ok(cardFixture({ question: input.question })),
    });
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <DecisionInbox projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    await userEvent.click(screen.getByRole("button", { name: "질문 직접 만들기" }));
    expect(screen.getByRole("textbox").all()).toHaveLength(3);
    const details = screen.getByRole("button", { name: "이유 · 비용 추가" }).first();
    await details.click();
    expect(screen.getByRole("textbox").all()).toHaveLength(5);
    await screen.getByRole("textbox", { name: /선택지 1 비용/u }).fill("30 min");
    await details.click();
    await userEvent.type(screen.getByRole("textbox", { name: "질문" }), "새 질문");
    await userEvent.type(screen.getByRole("textbox", { name: "선택지 1", exact: true }), "A");
    await userEvent.click(screen.getByRole("button", { name: "만들기" }));
    await expect.element(screen.getByText("새 목록")).toBeVisible();
    expect(fake.inputsOf("cardCreate")).toMatchObject([
      { options: [{ label: "A", cost: "30 min" }] },
    ]);
    slow.resolve(ok({ cards: [cardFixture({ question: "오래된 목록" })] }));
    await slow.promise;
    await expect.element(screen.getByText("새 목록")).toBeVisible();
    await expect.element(screen.getByText("오래된 목록")).not.toBeInTheDocument();
  });
});

describe("agent message decisions", () => {
  it("stays silent when a message has no decision block", async () => {
    using _locale = setup();
    const fake = createFakeResearch({
      cardFromAgentMessage: () =>
        ok({ type: "plain_text", text: "결과를 정리했어요.", reason: "no_block" }),
    });
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <AgentMessageDecision threadId={THREAD_ID} messageId={"m-agent" as never} />
      </ResearchHarness>,
    );
    await vi.waitFor(() => expect(fake.inputsOf("cardFromAgentMessage")).toHaveLength(1));
    expect(screen.container.querySelector("[role=note]")).toBeNull();
  });

  it("adds a quiet note when the fenced decision block is invalid", async () => {
    using _locale = setup();
    const fake = createFakeResearch({
      cardFromAgentMessage: () =>
        ok({ type: "plain_text", text: "```ntpo-decision {", reason: "invalid_json" }),
    });
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <AgentMessageDecision threadId={THREAD_ID} messageId={"m-agent" as never} />
      </ResearchHarness>,
    );
    await expect
      .element(screen.getByRole("note"))
      .toHaveAttribute("data-block-problem", "invalid_json");
  });

  it("shows a valid block as an agent proposal card", async () => {
    using _locale = setup();
    const fake = createFakeResearch({
      cardFromAgentMessage: () => ok({ type: "card", card: agentCardFixture() }),
    });
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <AgentMessageDecision threadId={THREAD_ID} messageId={"m-agent" as never} />
      </ResearchHarness>,
    );
    await expect.element(screen.getByText("에이전트 제안")).toBeVisible();
    await expect.element(screen.getByRole("radiogroup", { name: "선택지" })).toBeVisible();
  });
});
