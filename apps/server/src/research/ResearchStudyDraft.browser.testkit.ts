import * as C from "@ntpo/contracts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import type { FrameLocator, Page } from "playwright-core";
import { make as makeProcessRunner } from "../processRunner.ts";
import { dbFile, host, project } from "./ResearchAllocation.testkit.ts";
import { app, counts } from "./ResearchStudyDraft.testkit.ts";
import { awaitFile, pairDesktopSession, rpcClient } from "./ResearchStudyFlow.testkit.ts";

const decodeEvidence = Schema.decodeUnknownEffect(C.ResearchEvidenceListInput);
const decodeProject = Schema.decodeUnknownEffect(C.ResearchProjectInput);
const decodeWorkspaceGet = Schema.decodeUnknownEffect(C.ResearchWorkspaceStateGetInput);
const decodeWorkspaceSet = Schema.decodeUnknownEffect(C.ResearchWorkspaceStateSetInput);
const decodeThread = Schema.decodeUnknownEffect(C.ResearchThreadContextInput);
const decodeSetup = Schema.decodeUnknownEffect(C.ResearchStudySetupInput);
const decodeAnswer = Schema.decodeUnknownEffect(C.ResearchQuestionV2AnswerInput);
const decodeTick = Schema.decodeUnknownEffect(C.ResearchStudyTickInput);
const decodeReport = Schema.decodeUnknownEffect(C.ResearchReportReadInput);
const decodeReview = Schema.decodeUnknownEffect(C.ResearchReviewGetInput);
const decodeHistory = Schema.decodeUnknownEffect(C.ResearchFeedbackHistoryInput);
const decodeInbox = Schema.decodeUnknownEffect(C.ResearchInboxListInput);
const isResearchError = Schema.is(C.ResearchError);

type Outcome =
  | { readonly ok: true; readonly value: unknown }
  | {
      readonly ok: false;
      readonly failure: {
        readonly kind: "research" | "unavailable";
        readonly message: string;
        readonly reason?: C.ResearchErrorReason;
      };
    };

export const researchDraftFlow = ({ page, iframe }: { page: Page; iframe: FrameLocator }) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const file = yield* dbFile;
      return yield* Effect.gen(function* () {
        yield* project;
        const client = yield* rpcClient(yield* pairDesktopSession);
        const run = Effect.runPromiseWith(yield* Effect.context());
        type Failure =
          | Effect.Error<ReturnType<(typeof client)[typeof C.RESEARCH_WS_METHODS.studyStateGet]>>
          | Schema.SchemaError;
        const setup = yield* Deferred.make<Outcome>();
        const confirmed = yield* Deferred.make<Outcome>();
        const ticked = yield* Deferred.make<Outcome>();
        const methods: Record<string, (raw: unknown) => Effect.Effect<unknown, Failure>> = {
          workspaceStateGet: (raw) =>
            decodeWorkspaceGet(raw).pipe(
              Effect.flatMap(client[C.RESEARCH_WS_METHODS.workspaceStateGet]),
            ),
          workspaceStateSet: (raw) =>
            decodeWorkspaceSet(raw).pipe(
              Effect.flatMap(client[C.RESEARCH_WS_METHODS.workspaceStateSet]),
            ),
          studyStateGet: (raw) =>
            decodeProject(raw).pipe(Effect.flatMap(client[C.RESEARCH_WS_METHODS.studyStateGet])),
          studyConfigure: (raw) =>
            decodeSetup(raw).pipe(Effect.flatMap(client[C.RESEARCH_WS_METHODS.studyConfigure])),
          questionV2Answer: (raw) =>
            decodeAnswer(raw).pipe(Effect.flatMap(client[C.RESEARCH_WS_METHODS.questionV2Answer])),
          studyTick: (raw) =>
            decodeTick(raw).pipe(Effect.flatMap(client[C.RESEARCH_WS_METHODS.studyTick])),
          threadContext: (raw) =>
            decodeThread(raw).pipe(Effect.flatMap(client[C.RESEARCH_WS_METHODS.threadContext])),
          compassGet: (raw) =>
            decodeProject(raw).pipe(Effect.flatMap(client[C.RESEARCH_WS_METHODS.compassGet])),
          directionContextPreview: (raw) =>
            decodeProject(raw).pipe(
              Effect.flatMap(client[C.RESEARCH_WS_METHODS.directionContextPreview]),
            ),
          evidenceList: (raw) =>
            decodeEvidence(raw).pipe(Effect.flatMap(client[C.RESEARCH_WS_METHODS.evidenceList])),
          reportList: (raw) =>
            decodeProject(raw).pipe(Effect.flatMap(client[C.RESEARCH_WS_METHODS.reportList])),
          reportRead: (raw) =>
            decodeReport(raw).pipe(Effect.flatMap(client[C.RESEARCH_WS_METHODS.reportRead])),
          reviewGet: (raw) =>
            decodeReview(raw).pipe(Effect.flatMap(client[C.RESEARCH_WS_METHODS.reviewGet])),
          reviewFeedbackHistory: (raw) =>
            decodeHistory(raw).pipe(
              Effect.flatMap(client[C.RESEARCH_WS_METHODS.reviewFeedbackHistory]),
            ),
          inboxList: (raw) =>
            decodeInbox(raw).pipe(Effect.flatMap(client[C.RESEARCH_WS_METHODS.inboxList])),
        };
        yield* Effect.promise(() =>
          page.exposeFunction("ntpoResearchR2", (method: string, raw: unknown) =>
            run(
              Effect.gen(function* () {
                const call = methods[method];
                if (!call) throw new Error("Unexpected fixture RPC " + method);
                const result = yield* call(raw).pipe(Effect.result);
                const output: Outcome =
                  result._tag === "Success"
                    ? { ok: true, value: result.success }
                    : {
                        ok: false,
                        failure: isResearchError(result.failure)
                          ? {
                              kind: "research",
                              reason: result.failure.reason,
                              message: result.failure.message,
                            }
                          : { kind: "unavailable", message: String(result.failure) },
                      };
                if (method === "studyConfigure") yield* Deferred.succeed(setup, output);
                if (method === "questionV2Answer") yield* Deferred.succeed(confirmed, output);
                if (method === "studyTick") yield* Deferred.succeed(ticked, output);
                return output;
              }),
            ),
          ),
        );
        yield* Effect.promise(async () => {
          await iframe.getByRole("button", { name: "Mount unsent draft fixture" }).click();
          await iframe.getByRole("button", { name: "Research board" }).click();
          await iframe.getByRole("button", { name: "Create plan from design" }).click();
        });
        const proposed = yield* Deferred.await(setup);
        yield* Effect.logInfo("ntpo-r2-browser phase proposed", { ok: proposed.ok });
        let answer = proposed;
        if (proposed.ok) {
          yield* Effect.promise(async () => {
            await iframe.getByRole("button", { name: "Split with chat", exact: true }).waitFor();
            await iframe.getByRole("button", { name: "More study tools" }).click();
            await iframe.getByRole("menuitem", { name: "Pipeline & decision flow" }).click();
            await iframe
              .getByRole("navigation", { name: "Study stages" })
              .getByText("Plan approval", { exact: true })
              .waitFor();
            await iframe.getByRole("dialog").press("Escape");
          });
          yield* Effect.promise(() => iframe.getByTestId("v2-confirm").click());
          answer = yield* Deferred.await(confirmed);
          yield* Effect.logInfo("ntpo-r2-browser phase answered", { ok: answer.ok });
        }
        if (answer.ok) {
          const sql = yield* SqlClient.SqlClient;
          const [run] = yield* sql<{
            workspace_dir: string;
          }>`SELECT workspace_dir FROM research_study_runs`;
          if (!run?.workspace_dir) throw new Error("Confirmed plan has no local process workspace");
          yield* Effect.logInfo("ntpo-r2-browser phase waiting-workload", {
            workspace: run.workspace_dir,
          });
          yield* awaitFile(run.workspace_dir + "/done");
          yield* Effect.logInfo("ntpo-r2-browser phase workload-done");
          yield* (yield* makeProcessRunner()).run({
            command: "/usr/bin/pidwait",
            args: ["-F", run.workspace_dir + "/pid"],
          });
          // The mounted board polls until the real local process finishes.
          yield* Deferred.await(ticked);
          yield* Effect.logInfo("ntpo-r2-browser phase ticked");
          yield* Effect.promise(async () => {
            await iframe.getByRole("article", { name: "Study report", exact: true }).waitFor();
            await iframe
              .getByRole("region", { name: "Result summary", exact: true })
              .getByRole("heading", { name: "Supported under these conditions", exact: true })
              .and(iframe.locator('[data-assessment="supported"]'))
              .waitFor();
          });
        }
        const sql = yield* SqlClient.SqlClient;
        const [record] = yield* sql<{ thread_id: string | null; version: number; pending: number }>`
        SELECT s.thread_id,
          (SELECT COALESCE(MAX(version),0) FROM research_study_revisions) version,
          (SELECT COUNT(*) FROM research_questions_v2 WHERE status='open') pending
        FROM research_studies s ORDER BY s.created_at DESC LIMIT 1`;
        const observed = {
          proposed: proposed.ok,
          confirmed: answer.ok,
          failure: answer.ok ? null : answer.failure,
          storedThread: record?.thread_id ?? null,
          version: record?.version ?? 0,
          pending: record?.pending ?? 0,
          counts: yield* counts,
        };
        const failure = answer.ok ? null : answer.failure;
        if (failure)
          yield* Effect.promise(() =>
            iframe
              .getByRole("alert")
              .filter({
                hasText: failure.message,
              })
              .waitFor(),
          );
        const output = process.env.NTPO_R2_EVIDENCE_DIR;
        if (output)
          yield* Effect.promise(() =>
            page.screenshot({
              path: output + (answer.ok ? "/after-draft.png" : "/before-draft.png"),
            }),
          );
        yield* Effect.logInfo("ntpo-r2-browser-proof", observed);
        return observed;
      }).pipe(Effect.scoped, Effect.provide(app(file)));
    }).pipe(Effect.scoped, Effect.provide(host)),
  );
