import {
  MessageId,
  RunId,
  ThreadId,
  TurnItemId,
  type OrchestrationV2ThreadProjection,
} from "@ntpo/contracts";
import * as DateTime from "effect/DateTime";
import { expect, it } from "vite-plus/test";
import { timelineItemsWithinBudget } from "./threadReadItems.ts";

it("attributes automatic compaction to the system while preserving user messages", () => {
  const threadId = ThreadId.make("thread:test");
  const ids = [MessageId.make("message:compact"), MessageId.make("message:user")];
  const messages = [
    {
      id: ids[0],
      role: "user",
      text: "/compact",
      createdBy: "user",
      creationSource: "web",
      idleCompaction: "onReturn",
    },
    { id: ids[1], role: "user", text: "hello", createdBy: "user", creationSource: "web" },
  ] as unknown as OrchestrationV2ThreadProjection["messages"];
  const inputs = ids.map((messageId, index) => ({
    row: {
      position: index,
      visibility: "local",
      sourceThreadId: threadId,
      sourceItemId: TurnItemId.make(`item:${index}`),
      item: {
        type: "user_message",
        runId: RunId.make(`run:${index}`),
        messageId,
        status: "completed",
        title: null,
        text: index === 0 ? "/compact" : "hello",
        attachments: [],
        updatedAt: DateTime.makeUnsafe("2026-01-01T00:00:00Z"),
      },
    } as unknown as OrchestrationV2ThreadProjection["visibleTurnItems"][number],
    maxChars: 1000,
    messagesByThreadId: new Map([[threadId, messages]]),
    tasksByThreadId: new Map(),
  }));
  expect(timelineItemsWithinBudget({}, inputs, false).items.map((item) => item.createdBy)).toEqual([
    "system",
    "user",
  ]);
});

it("spends a tool call's text budget on content, not indentation", () => {
  const threadId = ThreadId.make("thread:test");
  const input = { files: Array.from({ length: 20 }, (_, index) => ({ line: index })) };
  const row = {
    position: 0,
    visibility: "local",
    sourceThreadId: threadId,
    sourceItemId: TurnItemId.make("item:tool"),
    item: {
      type: "dynamic_tool",
      runId: RunId.make("run:tool"),
      status: "completed",
      title: null,
      toolName: "read",
      input,
      output: "done",
      updatedAt: DateTime.makeUnsafe("2026-01-01T00:00:00Z"),
    },
  } as unknown as OrchestrationV2ThreadProjection["visibleTurnItems"][number];
  const [item] = timelineItemsWithinBudget(
    {},
    [{ row, maxChars: 500, messagesByThreadId: new Map(), tasksByThreadId: new Map() }],
    false,
  ).items;
  expect(item?.textTruncated).toBe(false);
  expect(JSON.parse(item?.text ?? "")).toEqual({ toolName: "read", input, output: "done" });
});
