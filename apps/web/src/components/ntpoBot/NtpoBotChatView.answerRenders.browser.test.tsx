import {
  type ChannelTaskChip,
  EnvironmentId,
  ThreadId,
  type OrchestrationV2ProjectedTurnItem,
} from "@ntpo/contracts";
import type { NtpoBotRow } from "@ntpo/client-runtime/ntpoBot";
import { Profiler, StrictMode, type ReactNode } from "react";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import "../../index.css";

// Renders counted through a hook each component calls on every render: the timeline's follow
// hook, the chat view's reply announcement, and each question card's typed answer.
const probe = vi.hoisted(() => ({
  timeline: 0,
  chat: 0,
  cards: new Map<string, number>(),
  kept: new Map<string, boolean>(),
}));
vi.mock("./useNtpoBotFollow", async (original) => {
  const real = await original<typeof import("./useNtpoBotFollow")>();
  return {
    ...real,
    useNtpoBotFollow: (...args: Parameters<typeof real.useNtpoBotFollow>) => {
      probe.timeline += 1;
      return real.useNtpoBotFollow(...args);
    },
  };
});
vi.mock("./useNtpoBotReplyAnnouncement", async (original) => {
  const real = await original<typeof import("./useNtpoBotReplyAnnouncement")>();
  return {
    ...real,
    useNtpoBotReplyAnnouncement: (...args: Parameters<typeof real.useNtpoBotReplyAnnouncement>) => {
      probe.chat += 1;
      return real.useNtpoBotReplyAnnouncement(...args);
    },
  };
});
vi.mock("./NtpoBotTypedAnswers", async (original) => {
  const real = await original<typeof import("./NtpoBotTypedAnswers")>();
  return {
    ...real,
    useNtpoBotTypedAnswer: (row: Parameters<typeof real.useNtpoBotTypedAnswer>[0]) => {
      probe.cards.set(row.id, (probe.cards.get(row.id) ?? 0) + 1);
      const typed = real.useNtpoBotTypedAnswer(row);
      probe.kept.set(row.id, typed?.kept ?? false);
      return typed;
    },
  };
});
vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  useThreadStatus: (ref: unknown) => (ref === null ? "empty" : "live"),
}));
vi.mock("../WorkspacePageHeader", () => ({
  WorkspacePageHeader: ({ children }: { children: ReactNode }) => <header>{children}</header>,
}));
vi.mock("./NtpoBotModelPicker", () => ({ NtpoBotModelPicker: () => null }));
vi.mock("./NtpoBotMemberModelPicker", () => ({ NtpoBotMemberModelPicker: () => null }));
vi.mock("./NtpoBotAvatar", () => ({
  NtpoBotAvatar: () => null,
  NtpoBotMainAvatar: () => null,
  NtpoBotSessionAvatar: () => null,
}));
vi.mock("../settings/MemorySettings", () => ({ MemorySettingsEntry: () => null }));
vi.mock("./NtpoBotTaskChip", () => ({ NtpoBotTaskChip: () => null }));

import { resetNavigationHoldsForTests } from "~/lib/navigationHolds";
import { NtpoBotChatView } from "./NtpoBotChatView";
import { NtpoBotQuestionCard } from "./NtpoBotQuestionCard";
import { NtpoBotTypedAnswersScope } from "./NtpoBotTypedAnswers";

type BotRow = Extract<NtpoBotRow, { kind: "bot" }>;
const env = EnvironmentId.make("env");

const question: BotRow = {
  kind: "bot",
  id: "q",
  text: "Which cache should the build use?",
  createdAt: "2026-11-16T09:00:00Z",
  tone: "question",
  proactive: true,
  replyTo: null,
  options: ["Keep", "Clear"],
  choices: ["Keep", "Clear"],
  answerTaskId: "task-1",
  answerQuestionId: "q-1",
  firstInGroup: true,
  groupPosition: "single",
};
const other: BotRow = {
  ...question,
  id: "r",
  text: "Which branch should it ship from?",
  options: ["Main", "Release"],
  choices: ["Main", "Release"],
  answerTaskId: "task-2",
  answerQuestionId: "q-2",
};

/** Task 1's chip recording an answer to its question. */
const recorded = {
  item: {
    id: "chip-task-1-4",
    type: "notification",
    ledgerTask: {
      taskId: "task-1",
      conversationId: "conversation",
      taskVersion: 4,
      title: "Build the release",
      status: "running",
      originKind: "ntpo",
      requesterLabel: "You",
      createdAt: "2026-11-16T08:00:00Z",
      updatedAt: "2026-11-16T09:04:00Z",
      openQuestionCount: 0,
      openQuestionIds: [],
      answeredQuestions: [{ questionId: "q-1" }],
    } as unknown as ChannelTaskChip,
  },
} as unknown as OrchestrationV2ProjectedTurnItem;

/** Clears the counts and holds a previous test may have left. */
function setup() {
  resetNavigationHoldsForTests();
  probe.timeline = 0;
  probe.chat = 0;
  probe.cards.clear();
  probe.kept.clear();
}

const counts = () => ({
  timeline: probe.timeline,
  chat: probe.chat,
  typed: probe.cards.get("q") ?? 0,
  other: probe.cards.get("r") ?? 0,
});

it("a keystroke in one question card redraws neither the timeline nor the chat view (#3442)", async () => {
  setup();
  const threadId = ThreadId.make("main-bot");
  await using screen = await render(
    <div style={{ display: "flex", height: 600, width: 640 }}>
      <NtpoBotChatView
        environmentId={env}
        availability={{ kind: "ready", bot: { environmentId: env, threadId } }}
        canOperate
        rows={[question, other]}
        onSend={() => true}
        onSendToTask={() => true}
        onRetryInput={() => {}}
        legacyAgentRoute={null}
      />
    </div>,
  );
  const field = screen.getByRole("textbox", { name: "Something else" }).nth(0);
  // The first keystroke creates the entry and takes the navigation hold; the next one is measured.
  await userEvent.type(field, "a");
  const before = counts();
  await userEvent.keyboard("b");
  await expect.element(field).toHaveValue("ab");
  const after = counts();
  expect({
    timeline: after.timeline - before.timeline,
    chat: after.chat - before.chat,
    typed: after.typed - before.typed,
  }).toEqual({ timeline: 0, chat: 0, typed: 1 });
  // The other card's one redraw is the known cost listed under Limits; fewer is fine.
  expect(after.other - before.other).toBeLessThanOrEqual(1);
});

it("under StrictMode, an answer its task records while the field is empty settles without render warnings (#3442)", async () => {
  setup();
  using errors = vi.spyOn(console, "error");
  const commits = { count: 0 };
  const view = (row: BotRow, items: ReadonlyArray<OrchestrationV2ProjectedTurnItem>) => (
    <StrictMode>
      <Profiler id="answers" onRender={() => void (commits.count += 1)}>
        <NtpoBotTypedAnswersScope destination="env:bot" visibleTurnItems={items} mainChat>
          <NtpoBotQuestionCard row={row} body={row.text} onPick={() => true} />
        </NtpoBotTypedAnswersScope>
      </Profiler>
    </StrictMode>
  );
  await using screen = await render(view(question, []), { router: false }); // No links in the card.
  const field = screen.getByRole("textbox", { name: "Something else" });
  await userEvent.type(field, "x");
  await userEvent.clear(field);
  expect(probe.kept.get("q")).toBe(true);
  const before = { commits: commits.count, card: probe.cards.get("q") ?? 0 };
  const answered: BotRow = { ...question, options: [], answer: "Keep", answerIndex: 0 };
  await screen.rerender(view(answered, [recorded]));
  await expect.element(field).not.toBeInTheDocument();
  await vi.waitFor(() => expect(probe.kept.get("q")).toBe(false));
  expect({
    commits: commits.count - before.commits,
    card: (probe.cards.get("q") ?? 0) - before.card,
  }).toEqual({ commits: 1, card: 2 });
  expect(errors).not.toHaveBeenCalled();
});
