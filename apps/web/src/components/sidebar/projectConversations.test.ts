import { EnvironmentId, ProjectId, ThreadId } from "@ntpo/contracts";
import { scopeThreadRef, scopedThreadKey } from "@ntpo/client-runtime/environment";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadFixture } from "../../test-fixtures";
import {
  conversationState,
  groupProjectConversations,
  listsProject,
  type ConversationState,
} from "./projectConversations";

const local = EnvironmentId.make("local");
const gpu = EnvironmentId.make("gpu");
const row = (id: string, projectId = "p1", environmentId = local) => ({
  environmentId,
  id: ThreadId.make(id),
  projectId: ProjectId.make(projectId),
});
const keyOf = (thread: ReturnType<typeof row>) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

function group(
  sections: Parameters<typeof groupProjectConversations<ReturnType<typeof row>>>[0]["sections"],
  options: {
    readonly states?: Readonly<Record<string, ConversationState>>;
    readonly limit?: number;
    readonly route?: ReturnType<typeof row>;
  } = {},
) {
  return groupProjectConversations({
    sections,
    stateOf: (_key, thread) => options.states?.[thread.id] ?? null,
    settledLimit: () => options.limit ?? 3,
    routeKey: options.route ? keyOf(options.route) : null,
  });
}
const shown = (groups: ReturnType<typeof group>, key: string) =>
  groups.get(key)?.rows.map(({ thread }) => String(thread.id));

describe("conversations grouped by project", () => {
  it("keeps projects of the same id on two machines apart", () => {
    const groups = group([["active", [row("here"), row("there", "p1", gpu)]]]);
    expect(shown(groups, "local:p1")).toEqual(["here"]);
    expect(shown(groups, "gpu:p1")).toEqual(["there"]);
  });

  it("lists what waits on the user first and finished work last", () => {
    const groups = group(
      [
        ["pinned", [row("pinned")]],
        ["active", [row("idle"), row("asks")]],
        ["snoozed", [row("later")]],
        ["settled", [row("done")]],
      ],
      { states: { asks: "yours", idle: "working" } },
    );
    expect(shown(groups, "local:p1")).toEqual(["asks", "pinned", "idle", "later", "done"]);
    expect(groups.get("local:p1")).toMatchObject({ yours: 1, working: true, unread: false });
  });

  it("holds back older finished work but never the open or unread conversation", () => {
    const settled = ["s1", "s2", "s3", "s4", "s5", "s6"].map((id) => row(id));
    const groups = group([["settled", settled]], {
      limit: 2,
      states: { s4: "unread" },
      route: settled[5]!,
    });
    expect(shown(groups, "local:p1")).toEqual(["s1", "s2", "s4", "s6"]);
    expect(groups.get("local:p1")).toMatchObject({ shownSettled: 4, unread: true });
    expect(groups.get("local:p1")?.settled).toHaveLength(6);
  });
});

describe("what a conversation asks of the reader", () => {
  const idle = makeThreadFixture({ id: ThreadId.make("t"), environmentId: local, runtime: null });
  const context = {
    childAttention: undefined,
    lift: undefined,
    lastVisitedAt: "2026-03-09T10:00:00.000Z",
    woke: false,
  };

  it("counts its own request, and one from work it handed out", () => {
    expect(conversationState(idle, context)).toBeNull();
    expect(conversationState({ ...idle, hasPendingApprovals: true }, context)).toBe("yours");
    expect(conversationState(idle, { ...context, childAttention: "input" })).toBe("yours");
    expect(conversationState(idle, { ...context, lift: "approval" })).toBe("yours");
  });

  it("follows launched work, and marks a wake or a reply not read yet", () => {
    expect(conversationState(idle, { ...context, lift: "working" })).toBe("working");
    expect(conversationState(idle, { ...context, lift: "unseen" })).toBe("unread");
    expect(conversationState(idle, { ...context, woke: true })).toBe("unread");
    const finished = { ...idle, notificationCompletedAt: "2026-03-09T10:05:00.000Z" };
    expect(conversationState(finished, context)).toBe("unread");
  });
});

it("lists an archived project only while a conversation there is unfinished", () => {
  const held = (rows: number, shownSettled: number) => ({
    rows: Array.from({ length: rows }) as never[],
    shownSettled,
  });
  expect(listsProject({}, undefined)).toBe(true);
  expect(listsProject({ isScratch: true }, undefined)).toBe(false);
  expect(listsProject({ isScratch: true }, held(1, 1))).toBe(true);
  expect(listsProject({ archivedAt: "2026-01-01" }, held(2, 2))).toBe(false);
  expect(listsProject({ archivedAt: "2026-01-01" }, held(2, 1))).toBe(true);
});
