import { ProjectId, ThreadId, EventId, MessageId, ProviderInstanceId } from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as DateTime from "effect/DateTime";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import * as Auth from "../auth/EnvironmentAuth.ts";
import * as Secrets from "../auth/ServerSecretStore.ts";
import * as Env from "../environment/ServerEnvironment.ts";
import * as Threads from "../orchestration-v2/ThreadManagementService.ts";
import { OrchestratorProjectionError } from "../orchestration-v2/Orchestrator.ts";
import * as Projection from "../orchestration-v2/ProjectionStore.ts";
import * as Results from "../threadResults/ThreadResultService.ts";
import * as Sqlite from "../persistence/Sqlite.ts";
import * as Research from "./ResearchService.ts";
import { projectId } from "./ResearchAllocation.testkit.ts";
import { setupInput } from "./ResearchStudyFlow.testkit.ts";

const threads = Layer.unwrap(
  Effect.gen(function* () {
    const projection = yield* Projection.ProjectionStoreV2;
    return Layer.mock(Threads.ThreadManagementService)({
      getThreadRecords: (id, fields, filter) =>
        projection
          .getThreadRecords(id, fields, filter)
          .pipe(
            Effect.mapError((cause) => new OrchestratorProjectionError({ threadId: id, cause })),
          ),
    });
  }),
);

export const app = (file: string) =>
  Layer.merge(
    Auth.layer,
    Research.layer.pipe(
      Layer.provide(Results.layer),
      Layer.provide(threads),
      Layer.provideMerge(Projection.layer),
    ),
  ).pipe(
    Layer.provideMerge(Sqlite.layerFromPath(file)),
    Layer.provide(Secrets.layer),
    Layer.provideMerge(Env.layerIdentity),
  );

export const input = {
  ...setupInput(projectId),
  locale: "en" as const,
  baselineCommand: "echo median_ms=12",
  experimentCommand: "echo median_ms=9",
  targets: [{ targetId: "local-machine", label: "Local", mode: "local" as const, allowed: true }],
  budgetCeiling: 60000,
};

export const savedThread = ThreadId.make("ntpo-existing-thread");
export const foreignThread = ThreadId.make("ntpo-other-thread");
export const missingThread = ThreadId.make("ntpo-unsent-draft");
export const otherProject = ProjectId.make("ntpo-other-project");
export const seedThreads = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at)
    VALUES(${otherProject},'Other project','/other-fixture','[]','2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z')`;
  const projection = yield* Projection.ProjectionStoreV2;
  const now = DateTime.makeUnsafe("2026-12-12T00:00:00.000Z");
  for (const [id, project] of [
    [savedThread, projectId],
    [foreignThread, otherProject],
  ] as const) {
    yield* projection.apply({
      id: EventId.make("ntpo-create-" + id),
      type: "thread.created",
      threadId: id,
      occurredAt: now,
      payload: {
        createdBy: "user",
        creationSource: "web",
        id,
        projectId: project,
        title: "Existing chat",
        providerInstanceId: ProviderInstanceId.make("codex"),
        modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
        runtimeMode: "full-access",
        interactionMode: "default",
        branch: null,
        worktreePath: null,
        activeProviderThreadId: null,
        lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: id },
        forkedFrom: null,
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
        settledOverride: null,
        settledAt: null,
        lastVisitedAt: null,
        deletedAt: null,
      },
    });
  }
  yield* projection.apply({
    id: EventId.make("ntpo-existing-message-event"),
    type: "message.updated",
    threadId: savedThread,
    occurredAt: now,
    payload: {
      id: MessageId.make("ntpo-existing-message"),
      threadId: savedThread,
      runId: null,
      nodeId: null,
      role: "user",
      text: "Earlier message",
      attachments: [],
      streaming: false,
      createdAt: now,
      updatedAt: now,
      createdBy: "user",
      creationSource: "web",
    },
  });
});

export const counts = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const [row] = yield* sql<{
    studies: number;
    questions: number;
    grants: number;
    holds: number;
    runs: number;
    turns: number;
    messages: number;
    threads: number;
    providerTurns: number;
    accounts: number;
  }>`SELECT
    (SELECT COUNT(*) FROM research_studies) studies,
    (SELECT COUNT(*) FROM research_questions_v2) questions,
    (SELECT COUNT(*) FROM research_allocation_grants) grants,
    (SELECT COUNT(*) FROM research_job_holds) holds,
    (SELECT COUNT(*) FROM research_study_runs) runs,
    (SELECT COUNT(*) FROM orchestration_v2_projection_runs) turns,
    (SELECT COUNT(*) FROM orchestration_v2_projection_messages) messages,
    (SELECT COUNT(*) FROM orchestration_v2_projection_threads) threads,
    (SELECT COUNT(*) FROM orchestration_v2_projection_provider_turns) providerTurns,
    (SELECT COUNT(*) FROM research_job_accounts) accounts`;
  if (!row) throw new Error("Missing persisted fixture counts");
  return row;
});
