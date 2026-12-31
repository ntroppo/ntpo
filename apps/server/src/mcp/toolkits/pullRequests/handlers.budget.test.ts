import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  SourceControlProviderKind,
} from "@ntpo/contracts";
import { assert, describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as SecureRandom from "effect/crypto/SecureRandom";

import { OrchestratorV2 } from "../../../orchestration-v2/Orchestrator.ts";
import { PullRequestSyncReactor } from "../../../orchestration-v2/PullRequestSyncReactor.ts";
import { ProjectService } from "../../../project/ProjectService.ts";
import { PullRequestReviewGuideService } from "../../../pullRequest/PullRequestReviewGuideService.ts";
import { PullRequestService } from "../../../pullRequest/PullRequestService.ts";
import { PullRequestWatchService } from "../../../pullRequest/PullRequestWatchService.ts";
import { McpInvocationContext } from "../../McpInvocationContext.ts";
import { HandlersLayer } from "../../McpToolAccess.ts";
import { liveThreadsLayer } from "../../McpToolAccess.testkit.ts";
import { SkipMcpResponseCap } from "../../mcpResponseCap.ts";
import { layer } from "./handlers.ts";
import { PullRequestsToolkit } from "./tools.ts";
import { PROJECT_ID, THREAD_ID, makeHarness, makeProject } from "./handlers.testkit.ts";
import { bytesOf, READ_BUDGET_BYTES } from "./readBudget.ts";

const entry = (number: number) => ({
  provider: SourceControlProviderKind.make("github"),
  host: "github.com",
  projectId: PROJECT_ID,
  projectTitle: "Project",
  repository: "sample-tools/ntpo",
  number,
  title: `PR ${number}`,
  url: `https://github.com/sample-tools/ntpo/pull/${number}`,
  author: null,
  headBranch: "feature",
  baseBranch: "main",
  state: "open" as const,
  isDraft: false,
  mergeability: "mergeable" as const,
  additions: 0,
  deletions: 0,
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
  viewerReviewRequested: false,
  labels: [],
});

describe("pull request reads within the budget", () => {
  it.effect(
    "keeps a search, a file and a conversation within 256 KiB and says what it left out",
    () =>
      Effect.gen(function* () {
        const big = "x".repeat(200 * 1024);
        const longUrl = `https://github.com/sample-tools/ntpo/pull/4?${"a".repeat(1500)}`;
        const comment = (id: string) => ({
          id,
          kind: "issue-comment" as const,
          author: null,
          body: big,
          createdAt: "2026-10-01T00:00:00.000Z",
          url: null,
          path: null,
          reviewState: null,
        });
        const harness = yield* makeHarness({
          service: {
            activity: () =>
              Effect.succeed({
                author: { login: "someone", name: "n".repeat(300 * 1024), avatarUrl: null },
                comments: [comment("c1"), comment("c2")],
                commentCount: 2,
                commentsTruncated: false,
                reviewThreads: [],
                commits: [1, 2].map((n) => ({
                  oid: `commit-${n}`,
                  messageHeadline: big,
                  committedDate: "2026-10-01T00:00:00.000Z",
                })),
              }),
            // A page that fits by itself but not beside the response's identity and cursor.
            threadComments: () =>
              Effect.succeed({
                comments: [{ ...comment("t1"), body: "x".repeat(256 * 1024 - 200) }],
                nextCursor: "next",
              }),
            diffFileContents: () =>
              Effect.succeed({ oldContents: "é".repeat(200 * 1024), newContents: "ok" }),
            list: (input) =>
              Effect.succeed({
                viewers: {},
                providers: [],
                entries:
                  input.query === "huge"
                    ? [
                        { ...entry(4), title: "\u0001".repeat(4096), url: longUrl },
                        { ...entry(5), title: big },
                      ]
                    : input.query === "many"
                      ? Array.from({ length: 300 }, (_, i) => ({
                          ...entry(i + 1),
                          title: "t".repeat(1000),
                        }))
                      : [entry(1), entry(2), entry(3)],
                errors: [],
                truncated: true,
                nextCursors: { "github.com/sample-tools/ntpo": "next" },
              }),
          },
        });
        const target = { url: "https://github.com/sample-tools/ntpo/pull/12" };
        const within = (value: unknown) =>
          expect(Buffer.byteLength(JSON.stringify(value), "utf8")).toBeLessThanOrEqual(256 * 1024);
        const activity = yield* harness.call("ntpo_pull_request_activity", target);
        // Every list shares one budget: commits after the kept comment are counted as left out.
        expect(activity.activity.comments.map((kept) => kept.id)).toEqual(["c1"]);
        expect([activity.commentsOmitted, activity.commitsOmitted]).toEqual([1, 2]);
        within(activity);
        const thread = yield* harness.call("ntpo_pull_request_review_thread", {
          ...target,
          threadId: "thread-1",
          cursor: "start",
        });
        expect([thread.comments.length, thread.commentsOmitted]).toEqual([0, 1]);
        within(thread);
        // A target whose echo alone overruns the budget is refused instead of answered oversized.
        const longTarget = { url: `${target.url}?${"q".repeat(300 * 1024)}` };
        const refusedActivity = yield* harness
          .call("ntpo_pull_request_activity", longTarget)
          .pipe(Effect.flip);
        const refusedThread = yield* harness
          .call("ntpo_pull_request_review_thread", {
            ...longTarget,
            threadId: "thread-1",
            cursor: "start",
          })
          .pipe(Effect.flip);
        expect([refusedActivity._tag, refusedThread._tag]).toEqual([
          "PullRequestReadTooLargeError",
          "PullRequestReadTooLargeError",
        ]);
        const file = yield* harness.call("ntpo_pull_request_file", {
          ...target,
          changeType: "change",
          oldPath: "a.ts",
          newPath: "a.ts",
        });
        expect(Buffer.byteLength(file.oldContents, "utf8")).toBeLessThanOrEqual(256 * 1024);
        expect(file.oldContents.endsWith("é")).toBe(true);
        expect([file.oldTruncated, file.newTruncated]).toEqual([true, false]);
        // Rows are never cut, so the service's cursors continue without a gap.
        const page = yield* harness.call("ntpo_pull_request_search", { state: "open", limit: 2 });
        expect(page.entries).toHaveLength(3);
        expect(page).toMatchObject({
          truncated: true,
          nextCursors: { "github.com/sample-tools/ntpo": "next" },
        });
        // One oversized row is clipped to a bounded form, so narrowing always makes progress.
        const huge = yield* harness.call("ntpo_pull_request_search", {
          state: "open",
          query: "huge",
        });
        expect(huge.entries.map((row) => row.number)).toEqual([4, 5]);
        expect(huge.rowsClipped).toBe(true);
        // Identifiers stay whole for follow-up reads; text is cut by its escaped JSON size.
        expect(huge.entries[0]?.url).toBe(longUrl);
        expect(Buffer.byteLength(JSON.stringify(huge.entries[0]?.title))).toBeLessThanOrEqual(1026);
        within(huge);
        const many = yield* harness
          .call("ntpo_pull_request_search", { state: "open", query: "many" })
          .pipe(Effect.flip);
        expect(many._tag).toBe("PullRequestReadTooLargeError");
      }).pipe(Effect.provideService(SkipMcpResponseCap, true)),
  );
});

describe("GitLab overview threads in the activity read", () => {
  it.effect("leaves room for the overview omission count before fitting the last thread", () =>
    Effect.gen(function* () {
      const activity = {
        reviewers: [],
        comments: [],
        commentCount: 0,
        commentsTruncated: false,
        reviewThreads: [],
        commits: [],
        reactions: [],
        overviewThreads: [],
      };
      const thread = {
        id: "overview",
        path: null,
        line: null,
        side: "right" as const,
        isResolved: false,
        isOutdated: false,
        comments: [],
      };
      let threadId = thread.id;
      const harness = yield* makeHarness({
        service: {
          activity: () =>
            Effect.succeed({ ...activity, overviewThreads: [{ ...thread, id: threadId }] }),
        },
      });
      const target = { url: "https://github.com/sample-tools/ntpo/pull/12" };
      const read = yield* harness.call("ntpo_pull_request_activity", target);
      const { overviewThreadsOmitted: _omitted, ...reply } = read;
      const count = 999_999_999;
      const shell = {
        ...reply,
        activity: { ...read.activity, overviewThreads: [] },
        commentsOmitted: count,
        reviewThreadsOmitted: count,
        commitsOmitted: count,
        reviewersOmitted: count,
        reactionsOmitted: count,
      };
      threadId += "x".repeat(READ_BUDGET_BYTES - bytesOf(shell) - bytesOf(thread) - 1);
      const full = yield* harness.call("ntpo_pull_request_activity", target);
      expect(full.activity.overviewThreads).toHaveLength(0);
      expect(full.overviewThreadsOmitted).toBe(1);
    }).pipe(Effect.provideService(SkipMcpResponseCap, true)),
  );

  it.effect(
    "fits overview threads into the read's budget, counts those left out, and omits the list when there is none",
    () =>
      Effect.gen(function* () {
        const thread = (id: string) => ({
          id,
          path: null,
          line: null,
          side: "right" as const,
          isResolved: false,
          isOutdated: false,
          comments: [
            {
              id: `${id}-note`,
              author: null,
              body: "x".repeat(200 * 1024),
              createdAt: "2026-10-01T00:00:00.000Z",
              url: null,
            },
          ],
        });
        const base = {
          comments: [],
          commentCount: 0,
          commentsTruncated: false,
          reviewThreads: [],
          commits: [],
        };
        let overview = true;
        const harness = yield* makeHarness({
          service: {
            activity: () =>
              Effect.succeed(
                overview ? { ...base, overviewThreads: [thread("o1"), thread("o2")] } : base,
              ),
          },
        });
        // The read does not depend on the host; the harness project is a GitHub checkout.
        const target = { url: "https://github.com/sample-tools/ntpo/pull/12" };
        const read = yield* harness.call("ntpo_pull_request_activity", target);
        expect(read.activity.overviewThreads?.map(({ id }) => id)).toEqual(["o1"]);
        expect(read.overviewThreadsOmitted).toBe(1);
        expect(Buffer.byteLength(JSON.stringify(read), "utf8")).toBeLessThanOrEqual(256 * 1024);

        overview = false;
        const plain = yield* harness.call("ntpo_pull_request_activity", target);
        expect(plain.activity).not.toHaveProperty("overviewThreads");
        expect(plain).not.toHaveProperty("overviewThreadsOmitted");
      }).pipe(Effect.provideService(SkipMcpResponseCap, true)),
  );
});

const fileInput = {
  url: "https://github.com/sample-tools/ntpo/pull/12",
  changeType: "change" as const,
  oldPath: "a.ts",
  newPath: "a.ts",
};

it.effect("pages each selected side by raw UTF-8 bytes and splits a shared limit fairly", () =>
  Effect.gen(function* () {
    const harness = yield* makeHarness({
      service: {
        diffFileContents: () => Effect.succeed({ oldContents: "abcde", newContents: "é\n🙂z" }),
      },
    });
    const both = yield* harness.call("ntpo_pull_request_file", { ...fileInput, maxBytes: 6 });
    expect(both).toMatchObject({
      oldContents: "abc",
      oldTotalBytes: 5,
      oldNextOffset: 3,
      newContents: "é\n",
      newTotalBytes: 8,
      newNextOffset: 3,
    });
    const old = yield* harness.call("ntpo_pull_request_file", {
      ...fileInput,
      side: "old",
      offset: both.oldNextOffset!,
      maxBytes: 2,
    });
    expect(old).toMatchObject({ oldContents: "de", newContents: "", oldTruncated: false });
    expect(old.oldNextOffset).toBeUndefined();
    const next = yield* harness.call("ntpo_pull_request_file", {
      ...fileInput,
      side: "new",
      offset: both.newNextOffset!,
      maxBytes: 4,
    });
    expect(next).toMatchObject({ oldContents: "", newContents: "🙂", newNextOffset: 7 });
    const last = yield* harness.call("ntpo_pull_request_file", {
      ...fileInput,
      side: "new",
      offset: next.newNextOffset!,
      maxBytes: 1,
    });
    expect(both.newContents + next.newContents + last.newContents).toBe("é\n🙂z");
    expect(last.newNextOffset).toBeUndefined();
    const middle = yield* harness.call("ntpo_pull_request_file", {
      ...fileInput,
      side: "new",
      offset: 4,
      maxBytes: 4,
    });
    expect(middle.newContents).toBe("🙂");
    const tooSmall = yield* harness
      .call("ntpo_pull_request_file", {
        ...fileInput,
        side: "new",
        offset: 3,
        maxBytes: 1,
      })
      .pipe(Effect.flip);
    expect(tooSmall._tag).toBe("PullRequestReadTooLargeError");
  }),
);

it.effect.each([
  ["antigravity", 8192],
  ["codex", 32768],
] as const)(
  "keeps escaped PR reads within the %s cap and refuses oversized search pages intact",
  ([driver, cap]) =>
    Effect.gen(function* () {
      const big = '\n"'.repeat(50000);
      const comments = Array.from({ length: 60 }, (_, i) => ({
        id: String(i),
        author: null,
        body: big.slice(0, 400),
        createdAt: "2026-10-01T00:00:00.000Z",
        url: null,
        path: null,
        reviewState: null,
        kind: "issue-comment" as const,
      }));
      const services = Layer.mergeAll(
        liveThreadsLayer,
        Layer.mock(OrchestratorV2)({ getThreadShell: () => Effect.succeed(null) }),
        Layer.mock(ProjectService)({ listShells: () => Effect.succeed([makeProject()]) }),
        Layer.mock(PullRequestReviewGuideService)({}),
        Layer.mock(PullRequestSyncReactor)({}),
        Layer.mock(PullRequestWatchService)({}),
        Layer.succeed(
          SecureRandom.SecureRandom,
          SecureRandom.make((size) => new Uint8Array(size)),
        ),
        Layer.mock(PullRequestService)({
          diffFileContents: () => Effect.succeed({ oldContents: big, newContents: big }),
          activity: () =>
            Effect.succeed({
              comments,
              commentCount: comments.length,
              commentsTruncated: false,
              reviewThreads: [],
              commits: [],
            }),
          threadComments: () => Effect.succeed({ comments, nextCursor: "next" }),
          list: ({ limit }) =>
            Effect.succeed({
              viewers: {},
              providers: [],
              entries: Array.from({ length: limit ?? 1 }, (_, i) => ({
                ...entry(i + 1),
                title: big,
              })),
              errors: [],
              truncated: true,
              nextCursors: { repo: "next" },
            }),
        }),
        Layer.succeed(McpInvocationContext, {
          environmentId: EnvironmentId.make("environment"),
          requestNamespace: "session",
          thread: {
            threadId: THREAD_ID,
            providerSessionId: "session",
            providerInstanceId: ProviderInstanceId.make(driver),
            providerDriver: ProviderDriverKind.make(driver),
          },
          client: undefined,
          capabilities: new Set(["pull-requests"] as const),
          issuedAt: 1,
        }),
      );
      const toolkit = yield* PullRequestsToolkit.pipe(
        Effect.provide(HandlersLayer.layer(layer).pipe(Layer.provide(services))),
      );
      const call = <Name extends keyof typeof PullRequestsToolkit.tools>(
        name: Name,
        params: Parameters<typeof toolkit.handle<Name>>[1],
      ) =>
        toolkit.handle(name, params).pipe(
          Stream.unwrap,
          Stream.runCollect,
          Effect.map((items) => items.at(-1)!.result),
          Effect.provide(services),
        );
      const target = { url: fileInput.url };
      const file = yield* call("ntpo_pull_request_file", {
        ...fileInput,
        side: "both",
        maxBytes: 500000,
      });
      const activity = yield* call("ntpo_pull_request_activity", target);
      const review = yield* call("ntpo_pull_request_review_thread", {
        ...target,
        threadId: "review",
        cursor: "start",
      });
      const search = yield* call("ntpo_pull_request_search", { state: "open", limit: 2 });
      for (const value of [file, activity, review, search]) {
        expect(bytesOf({ status: "ok", value })).toBeLessThanOrEqual(cap);
      }
      assert("oldContents" in file);
      assert("commentsOmitted" in activity);
      assert("commentsOmitted" in review);
      assert("entries" in search);
      expect(file.oldContents.length).toBeGreaterThan(cap / 6);
      expect(file.newContents.length).toBeGreaterThan(cap / 6);
      expect(activity.commentsOmitted).toBeGreaterThan(0);
      expect(review.commentsOmitted).toBeGreaterThan(0);
      expect(search.entries).toHaveLength(2);
      const refused = yield* call("ntpo_pull_request_search", {
        state: "open",
        limit: driver === "antigravity" ? 10 : 40,
      }).pipe(Effect.flip);
      expect(refused._tag).toBe("PullRequestReadTooLargeError");
      const inner = yield* call("ntpo_pull_request_file", fileInput).pipe(
        Effect.provideService(SkipMcpResponseCap, true),
      );
      expect(bytesOf(inner)).toBeGreaterThan(250 * 1024);
      expect(bytesOf(inner)).toBeLessThanOrEqual(READ_BUDGET_BYTES);
    }),
);
