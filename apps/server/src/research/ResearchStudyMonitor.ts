import { AuthSessionId } from "@ntpo/contracts";
import * as DateTime from "effect/DateTime";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Schedule from "effect/Schedule";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as AutomationHold from "../automationHold.ts";
import * as AuthSessions from "../persistence/AuthSessions.ts";
import * as Config from "../config.ts";
import * as Environment from "../environment/ServerEnvironment.ts";
import * as Activation from "../serverActivation.ts";
import * as Results from "../threadResults/ThreadResultService.ts";
import * as Research from "./ResearchService.ts";
import { directPersonSession } from "./ResearchPersonAdmission.ts";
import { observeLocalStudyRun, observeSshStudyRun, projectRunsRoot } from "./ResearchStudyRuns.ts";

export class ResearchStudyMonitor extends Context.Service<
  ResearchStudyMonitor,
  {
    readonly sweep: Effect.Effect<number>;
    readonly run: Effect.Effect<void>;
  }
>()("ntpo/research/ResearchStudyMonitor") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const sessions = yield* AuthSessions.AuthSessionRepository;
  const root = projectRunsRoot((yield* Config.ServerConfig).stateDir);
  const context = yield* Effect.context<
    | SqlClient.SqlClient
    | Research.ResearchService
    | Environment.ServerEnvironmentIdentity
    | ChildProcessSpawner.ChildProcessSpawner
  >();
  const cursor = yield* Ref.make("");
  const sshBackoff = yield* Ref.make<
    ReadonlyMap<string, { readonly failures: number; readonly nextAt: number }>
  >(new Map());
  const lock = yield* Semaphore.make(1);
  const candidates = Effect.fn("ResearchStudyMonitor.candidates")(function* (after: string) {
    const now = DateTime.formatIso(yield* DateTime.now);
    return yield* sql<{ run_id: string; target_mode: string; owner_session_id: string }>`
      SELECT run_id, target_mode, owner_session_id FROM (
        SELECT r.run_id, r.target_mode, COALESCE(
          own.session_id,
          (SELECT a.session_id FROM auth_sessions a
           WHERE a.principal_kind='person'
             AND (a.method='browser-session-cookie' OR (a.method='bearer-access-token' AND a.subject='desktop-bootstrap'
               AND EXISTS(SELECT 1 FROM json_each(a.scopes) WHERE value='orchestration:read')))
             AND a.revoked_at IS NULL AND a.issued_at<=${now} AND a.expires_at>${now}
             AND a.pen_member_node IS NULL AND a.pen_mesh_id IS NULL AND a.connect_access_generation IS NULL
             AND a.subject NOT IN ('cloud-connect','reusable-dev-token','reusable-dev-token-child')
             AND EXISTS(SELECT 1 FROM json_each(a.scopes) WHERE value='orchestration:operate')
           ORDER BY a.issued_at DESC LIMIT 1)
        ) AS owner_session_id FROM research_study_runs r
        JOIN research_studies s ON s.study_id=r.study_id
        JOIN research_allocation_owners ao ON ao.authority_id=s.authority_id AND ao.project_id=s.project_id AND ao.session_id=s.owner_session_id
        LEFT JOIN research_desktop_continuations dc ON dc.owner_session_id=s.owner_session_id
        LEFT JOIN auth_sessions own ON own.session_id=COALESCE(dc.active_session_id,s.owner_session_id)
          AND own.revoked_at IS NULL AND own.expires_at>${now}
        JOIN projection_projects p ON p.project_id=r.project_id
        JOIN research_job_outbox o ON o.dispatch_id=r.dispatch_id AND o.attempt_id=r.attempt_id
        WHERE ((r.target_mode='local' AND s.coordinator_mode='local')
            OR (r.target_mode='ssh' AND s.coordinator_mode IN ('local','ssh')))
          AND s.status IN ('running','awaiting_plan') AND p.deleted_at IS NULL
          AND r.status IN ('running','unknown','cancel_requested')
          AND r.workspace_dir IS NOT NULL AND o.claimed=1 AND r.run_id>${after}
      ) WHERE owner_session_id IS NOT NULL
      ORDER BY run_id LIMIT 4
    `;
  });
  const sweepPass = Effect.fn("ResearchStudyMonitor.sweep")(
    function* () {
      if (yield* AutomationHold.isHeld) return 0;
      const nowMs = (yield* DateTime.now).epochMilliseconds;
      const after = yield* Ref.get(cursor);
      let rows = yield* candidates(after);
      if (rows.length === 0 && after !== "") {
        yield* Ref.set(cursor, "");
        rows = yield* candidates("");
      }
      let observed = 0;
      for (const row of rows) {
        yield* Ref.set(cursor, row.run_id);
        if (row.target_mode === "ssh") {
          const entry = (yield* Ref.get(sshBackoff)).get(row.run_id);
          if (entry && nowMs < entry.nextAt) continue;
        }
        observed += 1;
        yield* Effect.gen(function* () {
          const record = yield* sessions.getById({
            sessionId: AuthSessionId.make(row.owner_session_id),
          });
          if (Option.isNone(record)) return;
          const stored = record.value;
          const person = yield* directPersonSession({
            sessionId: stored.sessionId,
            subject: stored.subject,
            scopes: stored.scopes,
            method: stored.method,
            principalKind: stored.principalKind,
            expiresAt: stored.expiresAt,
            ...(stored.penBinding === null ? {} : { penBinding: stored.penBinding }),
            ...(stored.connectAccessGeneration == null
              ? {}
              : { connectAccessGeneration: stored.connectAccessGeneration }),
          }).pipe(Effect.option);
          if (Option.isNone(person)) return;
          if (row.target_mode === "ssh") {
            const outcome = yield* observeSshStudyRun(root, row.run_id, person.value);
            yield* Ref.update(sshBackoff, (map) => {
              const next = new Map(map);
              if (outcome === "disconnected") {
                const failures = (map.get(row.run_id)?.failures ?? 0) + 1;
                const delayMs = Math.min(60_000, 5_000 * 2 ** (failures - 1));
                next.set(row.run_id, { failures, nextAt: nowMs + delayMs });
              } else {
                next.delete(row.run_id);
              }
              return next;
            });
          } else {
            yield* observeLocalStudyRun(root, row.run_id, person.value);
          }
        }).pipe(
          Effect.catchCause(() =>
            Effect.gen(function* () {
              if (row.target_mode === "ssh") {
                yield* Ref.update(sshBackoff, (map) => {
                  const next = new Map(map);
                  const failures = (map.get(row.run_id)?.failures ?? 0) + 1;
                  const delayMs = Math.min(60_000, 5_000 * 2 ** (failures - 1));
                  next.set(row.run_id, { failures, nextAt: nowMs + delayMs });
                  return next;
                });
              }
              yield* Effect.logWarning("Study observation failed", {
                runId: row.run_id,
                targetMode: row.target_mode,
              });
            }),
          ),
        );
      }
      return observed;
    },
    lock.withPermits(1),
    Effect.catchCause(() =>
      Effect.logWarning("Local study monitor pass failed").pipe(Effect.as(0)),
    ),
    Effect.provideContext(context),
  );
  return ResearchStudyMonitor.of({
    sweep: sweepPass(),
    run: sweepPass().pipe(Effect.repeat(Schedule.spaced("5 seconds")), Effect.asVoid),
  });
});

export const layer = Layer.effect(ResearchStudyMonitor, make).pipe(
  Layer.provide(AuthSessions.layer),
);
export const layerRunning = Layer.effectDiscard(
  Effect.gen(function* () {
    const monitor = yield* ResearchStudyMonitor;
    yield* Activation.forkParked(monitor.run);
  }),
).pipe(Layer.provideMerge(layer));

export const layerServer = layerRunning.pipe(
  Layer.provideMerge(Research.layer.pipe(Layer.provide(Results.layer))),
);
