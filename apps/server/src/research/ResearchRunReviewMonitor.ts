import { ProjectId, RESEARCH_AUTO_REVIEW_WINDOW_MS } from "@ntpo/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as SqlClient from "effect/sql/SqlClient";
import { SocketSession } from "../auth/SessionSocketLifetime.ts";
import * as AutomationHold from "../automationHold.ts";
import * as Environment from "../environment/ServerEnvironment.ts";
import * as AuthSessions from "../persistence/AuthSessions.ts";
import { ProviderInstanceRegistry } from "../provider/ProviderInstanceRegistry.ts";
import * as Activation from "../serverActivation.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import { TextGeneration } from "../textGeneration/TextGeneration.ts";
import { makeMaster } from "./ResearchMaster.ts";
import { newestPersonSession, storedPerson } from "./ResearchPersonSession.ts";
import { recordMissingReviewer, runReviewGeneration, startRunReview } from "./ResearchRunReview.ts";
import { classifyStudy, readRunRevision } from "./ResearchStudyReports.ts";

// Providers report their models a while after the server starts.
const REVIEWER_GRACE_MS = 2 * 60_000;
const MAX_DUE_RUNS = 100;

// An unreadable revision counts as conclusive, so starting its review reports the problem.
const checksWereInconclusive = (projectId: ProjectId, runId: string) =>
  readRunRevision(projectId, runId).pipe(
    Effect.map(({ material }) => classifyStudy(material).assessment === "inconclusive"),
    Effect.orElseSucceed(() => false),
  );

export class ResearchRunReviewMonitor extends Context.Service<
  ResearchRunReviewMonitor,
  { readonly sweep: Effect.Effect<void>; readonly run: Effect.Effect<void> }
>()("ntpo/research/ResearchRunReviewMonitor") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const sessions = yield* AuthSessions.AuthSessionRepository;
  const settingsService = yield* ServerSettingsService;
  const context = yield* Effect.context<
    | SqlClient.SqlClient
    | Environment.ServerEnvironmentIdentity
    | ProviderInstanceRegistry
    | TextGeneration
    | ServerSettingsService
    | FileSystem.FileSystem
  >();
  const sweep = Effect.fn("ResearchRunReviewMonitor.sweep")(
    function* () {
      const settings = yield* settingsService.getSettings;
      if (settings.researchReviewStart === "manual" || (yield* AutomationHold.isHeld)) return;
      const all = settings.researchReviewStart === "auto" ? 1 : 0;
      const now = yield* DateTime.now;
      const candidates = yield* sql<{
        run_id: string;
        study_id: string;
        project_id: string;
        finished_at: number;
        session_id: string | null;
      }>`SELECT r.run_id, r.study_id, r.project_id, r.finished_at,
          ${newestPersonSession(sql, DateTime.formatIso(now))} AS session_id
        FROM research_study_runs r
        JOIN research_studies s ON s.study_id=r.study_id
        JOIN research_questions_v2 q ON q.question_id=r.question_id AND q.challenge_id IS NOT NULL
        JOIN projection_projects p ON p.project_id=r.project_id AND p.deleted_at IS NULL
        WHERE r.status='completed'
          AND r.finished_at>${now.epochMilliseconds - RESEARCH_AUTO_REVIEW_WINDOW_MS}
          AND (${all}=1 OR s.auto_review=1)
          AND NOT EXISTS(SELECT 1 FROM research_study_reviews v WHERE v.run_id=r.run_id)
        ORDER BY r.finished_at LIMIT ${MAX_DUE_RUNS}`;
      // Look past inconclusive runs, or the oldest one would hold back every later review.
      let due: (typeof candidates)[number] | undefined;
      for (const run of candidates) {
        if (yield* checksWereInconclusive(ProjectId.make(run.project_id), run.run_id)) continue;
        due = run;
        break;
      }
      if (!due?.session_id) return;
      const person = yield* storedPerson(sessions, due.session_id);
      if (Option.isNone(person)) return;
      const forPerson = makeMaster.pipe(Effect.provideService(SocketSession, person.value));
      const master = yield* forPerson;
      const routes = yield* master.models();
      const chosen = settings.researchReviewModelSelection;
      const route = chosen
        ? routes.find((r) => r.instanceId === chosen.instanceId && r.model === chosen.model)
        : routes[0];
      const blind = settings.researchReviewHidesConclusion;
      if (!route) {
        if (now.epochMilliseconds - due.finished_at > REVIEWER_GRACE_MS)
          yield* recordMissingReviewer(due.study_id, due.run_id, blind);
        return;
      }
      const generation = yield* TextGeneration;
      yield* startRunReview(
        person.value,
        {
          request: (input) =>
            forPerson.pipe(
              Effect.provideService(TextGeneration, runReviewGeneration(generation, input.bundle)),
              Effect.flatMap((reviewer) => reviewer.request(input)),
            ),
        },
        {
          projectId: ProjectId.make(due.project_id),
          studyId: due.study_id,
          runId: due.run_id,
          route,
          blind,
        },
        { trigger: "auto", awaitResult: true },
      );
    },
    Effect.catchCause(() => Effect.logWarning("Automatic review pass failed")),
    Effect.provideContext(context),
  );
  return ResearchRunReviewMonitor.of({
    sweep: sweep(),
    run: sweep().pipe(Effect.repeat(Schedule.spaced("5 seconds")), Effect.asVoid),
  });
});

export const layer = Layer.effect(ResearchRunReviewMonitor, make).pipe(
  Layer.provide(AuthSessions.layer),
);
export const layerRunning = Layer.effectDiscard(
  Effect.gen(function* () {
    const monitor = yield* ResearchRunReviewMonitor;
    yield* Activation.forkParked(monitor.run);
  }),
).pipe(Layer.provideMerge(layer));
