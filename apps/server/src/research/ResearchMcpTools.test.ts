import { desktopMemoryConfig } from "./ResearchMemory.testkit.ts";
import { expect, it } from "@effect/vitest";
import {
  EnvironmentAuthorizationError,
  EnvironmentId,
  MessageId,
  ProjectId,
  ProviderInstanceId,
  RunId,
  ThreadId,
  ResearchReportVersion,
  ResearchAgentProposal,
  type OrchestrationV2ConversationMessage,
} from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";
import * as Schema from "effect/Schema";
import { McpSchema, McpServer } from "effect/ai";
import * as Server from "../mcp/McpHttpServer.ts";
import { HostThreadsMcpService } from "../mcp/HostThreadsMcpService.ts";
import { layerMemorySecretStore } from "../mcp/OrchestratorMcpToolkit.integration.testkit.ts";
import { layerResearchToolkit } from "../mcp/ResearchMcpRegistration.ts";
import { McpInvocationContext, type McpInvocationScope } from "../mcp/McpInvocationContext.ts";
import {
  idleThreadProjection,
  liveThreadShell,
  layerPermissionProfilesOff,
} from "../mcp/McpToolAccess.testkit.ts";
import { selectThreadRecords } from "../orchestration-v2/ntpo/ProjectionStoreMemoryReads.ts";
import { ThreadManagementService } from "../orchestration-v2/ThreadManagementService.ts";
import * as Sqlite from "../persistence/Sqlite.ts";
import * as Results from "../threadResults/ThreadResultService.ts";
import * as Research from "./ResearchService.ts";
import { AgentStudyGetResult, AgentStudyUnchangedResult } from "./ResearchStudyAgentApi.ts";
import { getWorkspaceState } from "./ResearchWorkspaceState.ts";

const decodeStudy = Schema.decodeUnknownEffect(AgentStudyGetResult);
const decodeUnchanged = Schema.decodeUnknownEffect(AgentStudyUnchangedResult);
const decodeReport = Schema.decodeUnknownEffect(ResearchReportVersion);
const decodeProposal = Schema.decodeUnknownEffect(ResearchAgentProposal);
const threadId = ThreadId.make("research-test");
const sibling = ThreadId.make("sibling");
const foreign = ThreadId.make("other-project-thread");
const project = ProjectId.make("project");
const runId = RunId.make("current-run");
const scope: McpInvocationScope = {
  environmentId: EnvironmentId.make("test"),
  requestNamespace: "session",
  issuedAt: 0,
  thread: {
    threadId,
    providerInstanceId: ProviderInstanceId.make("codex"),
    providerSessionId: "test",
  },
  client: undefined,
  capabilities: new Set(["orchestration"]),
  grantedScopes: ["orchestration:read"],
  readOnly: false,
  reauthorize: () => Effect.void,
};
const shell = (id: ThreadId) => ({
  ...liveThreadShell(id, { activeRunId: runId }),
  projectId: id === foreign ? ProjectId.make("foreign") : project,
});
const option = {
  id: "a",
  label: "A",
  rationale: "Controls variability",
  cost: "2 hours",
  recommended: true,
};
const proposal = { version: 1, kind: "proposal", question: "Repeat?", options: [option] };
const specs = [
  ["valid", proposal],
  ["empty", { ...proposal, options: [] }],
  [
    "four",
    {
      ...proposal,
      options: ["a", "b", "c", "d"].map((id) => ({ ...option, id, recommended: false })),
    },
  ],
  ["two-recommended", { ...proposal, options: [option, { ...option, id: "b" }] }],
  ["duplicate", { ...proposal, options: [option, { ...option, recommended: false }] }],
  ["missing", { ...proposal, options: [{ id: "a", label: "A" }] }],
  ["wrong-cost", { ...proposal, options: [{ ...option, cost: 2 }] }],
  [
    "reference",
    {
      ...proposal,
      options: [{ ...option, evidenceRef: { type: "thread_run", threadId: sibling, runId } }],
    },
  ],
  ["question", { ...proposal, kind: "question" }],
  ["user", proposal],
  ["stream", proposal],
  ["foreign-message", proposal],
] as const;
const projection = (id: ThreadId) => {
  const thread = shell(id);
  return {
    ...idleThreadProjection(thread),
    runs: [
      {
        id: runId,
        threadId: id,
        ordinal: 1,
        providerInstanceId: thread.providerInstanceId,
        modelSelection: thread.modelSelection,
        providerThreadId: null,
        userMessageId: MessageId.make("prompt"),
        rootNodeId: null,
        activeAttemptId: null,
        status: "running" as const,
        requestedAt: thread.createdAt,
        startedAt: thread.createdAt,
        completedAt: null,
        checkpointId: null,
        contextHandoffId: null,
      },
    ],
  };
};
const messages = new Map<MessageId, OrchestrationV2ConversationMessage>(
  specs.map(([key, body]) => {
    const id = MessageId.make(key);
    const at = shell(threadId).createdAt;
    return [
      id,
      {
        id,
        threadId: key === "foreign-message" ? foreign : threadId,
        runId,
        nodeId: null,
        role: key === "user" ? "user" : "assistant",
        createdBy: "user",
        creationSource: "web",
        attachments: [],
        createdAt: at,
        updatedAt: at,
        streaming: key === "stream",
        text: "```ntpo-decision\n" + JSON.stringify(body) + "\n```",
      },
    ];
  }),
);
const threads = Layer.mock(ThreadManagementService)({
  getThreadShell: (id) => Effect.succeed(shell(id)),
  getThreadRecords: (id, fields, filter) =>
    Effect.succeed(selectThreadRecords(projection(id), fields, filter)),
  getMessagesById: (id, ids) =>
    Effect.succeed(
      new Map([...messages].filter(([key, m]) => m.threadId === id && ids.includes(key))),
    ),
});
const registered = Layer.merge(
  Server.catalogRegistrations.research,
  layerResearchToolkit(Server.toolkitRegistration),
).pipe(
  Layer.provideMerge(Research.layer.pipe(Layer.provide(Results.layer))),
  Layer.provideMerge(threads),
  Layer.provide(layerPermissionProfilesOff),
  Layer.provideMerge(Sqlite.layerMemory),
  Layer.provide(desktopMemoryConfig),
  Layer.provideMerge(Server.layerInProcessMcpServer),
);
const clientInfo = { name: "research-test", version: "1" };
const client = McpSchema.McpServerClient.of({
  clientId: 1,
  protocolVersion: "2025-06-18",
  clientInfo,
  clientCapabilities: {},
  initializePayload: { protocolVersion: "2025-06-18", clientInfo, capabilities: {} },
  getClient: Effect.die("unused"),
});
const call = Effect.fn("test.researchCall")(function* (
  verb: string,
  args: Record<string, unknown> = {},
  caller = scope,
) {
  const server = yield* McpServer.McpServer;
  return yield* server
    .callTool({ name: "ntpo_research_" + verb, arguments: args })
    .pipe(
      Effect.provideService(McpSchema.McpServerClient, client),
      Effect.provideService(McpInvocationContext, caller),
    );
});
const tools = [
  "compass_get",
  "memory_search",
  "evidence_list",
  "report_read",
  "review_get",
  "report_publish",
  "card_propose",
  "study_get",
  "study_propose_plan",
  "study_record_metrics",
  "study_journal_add",
  "study_draft_setup",
];
const sample = { title: "Trial", markdown: "# One" };
it.effect(
  "publishes immutable versions in the authenticated active run and proposes an agent-authored card from its completed message",
  () =>
    Effect.gen(function* () {
      const server = yield* McpServer.McpServer;
      expect(server.tools.map(({ tool }) => tool.name).sort()).toEqual(
        tools.map((name) => "ntpo_research_" + name).sort(),
      );
      const first = yield* decodeReport((yield* call("report_publish", sample)).structuredContent);
      expect(first).toMatchObject({ version: 1, projectId: project, threadId, runId });
      const second = yield* call("report_publish", {
        ...sample,
        markdown: "# Two",
        reportId: first.reportId,
      });
      expect(second.structuredContent).toMatchObject({
        version: 2,
        threadId,
        runId,
        reportId: first.reportId,
      });
      expect(
        (yield* call("report_read", { reportId: first.reportId, version: 1 })).structuredContent,
      ).toMatchObject({ markdown: "# One" });
      expect(
        (yield* call("report_read", { reportId: first.reportId })).structuredContent,
      ).toMatchObject({ markdown: "# Two" });
      expect(
        (yield* call("review_get", { reportId: first.reportId })).structuredContent,
      ).toMatchObject({ latestVersion: 2, comments: [] });
      expect((yield* call("compass_get")).structuredContent).toMatchObject({ projectId: project });
      const service = yield* Research.ResearchService;
      const own = yield* service.evidenceLinkRun({ projectId: project, threadId, runId });
      yield* service.evidenceLinkRun({ projectId: project, threadId: sibling, runId });
      yield* service.evidenceLinkRun({
        projectId: shell(foreign).projectId,
        threadId: foreign,
        runId,
      });
      expect((yield* call("evidence_list")).structuredContent).toEqual({ evidence: [own] });
      const card = yield* decodeProposal(
        (yield* call("card_propose", { messageId: "valid" })).structuredContent,
      );
      expect(card).toMatchObject({
        author: "agent",
        kind: "proposal",
        projectId: project,
        threadId,
        status: "open",
        lockedDecisionId: null,
        source: { messageId: "valid", threadId },
        options: [{ ...option, evidenceRef: null }],
      });
      expect((yield* call("card_propose", { messageId: "valid" })).structuredContent).toMatchObject(
        { id: card.id },
      );
    }).pipe(Effect.provide(registered)),
);

it.effect(
  "refuses malformed cards, user messages, streams and foreign message IDs without inserting cards",
  () =>
    Effect.gen(function* () {
      for (const [id] of specs.filter(([id]) => id !== "valid")) {
        expect((yield* call("card_propose", { messageId: id })).isError, id).toBe(true);
      }
      const service = yield* Research.ResearchService;
      expect((yield* service.inboxList({ projectId: project })).cards).toEqual([]);
    }).pipe(Effect.provide(registered)),
);

it.effect("rejects impersonation and human-only operations on every research entry point", () =>
  Effect.gen(function* () {
    const restricted = [
      ["decision_lock", { question: "Q", label: "A" }],
      ["decision_withdraw", { decisionId: "rd", confirm: true }],
      ["card_select", { cardId: "c", optionId: "a" }],
      ["review_comment_set_state", { commentId: "c", state: "resolved" }],
      ["review_comment_set_state", { commentId: "c", state: "open" }],
      ["direction_context_set", { enabled: true, expectedRevision: 0 }],
      ["gate_override_request", { checkId: "g" }],
      ["gate_override_confirm", { checkId: "g", confirmationId: "c", reason: "ok" }],
    ] as const;
    for (const [forbidden, fields] of restricted) {
      const unknown = yield* Effect.result(call(forbidden, fields));
      expect(unknown._tag === "Failure" || unknown.success.isError, forbidden).toBeTruthy();
      for (const name of tools) {
        const refused = yield* call(name, { ...validArgs(name), ...fields });
        expect(refused.isError, name + " " + forbidden).toBe(true);
        expect(refused.content[0]).toMatchObject({
          type: "text",
          text: expect.stringContaining("does not take"),
        });
      }
    }
    for (const key of [
      "threadId",
      "projectId",
      "runId",
      "author",
      "status",
      "lockedDecisionId",
      "options",
      "source",
      "capabilities",
    ]) {
      for (const name of tools)
        expect(
          (yield* call(name, { ...validArgs(name), [key]: "forged" })).isError,
          key + " " + name,
        ).toBe(true);
    }
  }).pipe(Effect.provide(registered)),
);
it.effect("refuses human research RPC paths through the generic MCP dispatcher", () =>
  Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    for (const path of [
      "decisionLock",
      "decisionWithdraw",
      "cardSelect",
      "reviewCommentSetState",
      "directionContextSet",
      "gateOverrideRequest",
      "gateOverrideConfirm",
    ]) {
      const result = yield* server
        .callTool({ name: "ntpo_call", arguments: { path: "research." + path } })
        .pipe(
          Effect.provideService(McpSchema.McpServerClient, client),
          Effect.provideService(McpInvocationContext, scope),
        );
      expect(result.structuredContent).toMatchObject({
        status: "error",
        error: { code: "not_found", reason: "unknown_path" },
      });
    }
  }).pipe(
    Effect.provide(
      Server.catalogRegistrations.agentSurface.pipe(
        Layer.provide(layerMemorySecretStore),
        Layer.provide(Layer.mock(HostThreadsMcpService)({})),
        Layer.provide(layerPermissionProfilesOff),
        Layer.provide(threads),
        Layer.provideMerge(Sqlite.layerMemory),
        Layer.provide(desktopMemoryConfig),
        Layer.provideMerge(Server.layerInProcessMcpServer),
      ),
    ),
  ),
);

function validArgs(name: string) {
  if (name === "memory_search") return { query: "p95" };
  switch (name) {
    case "report_publish":
      return sample;
    case "card_propose":
      return { messageId: "valid" };
    case "report_read":
    case "review_get":
      return { reportId: "missing" };
    case "study_propose_plan":
      return {
        question: "Which run next?",
        choices: [
          {
            id: "o1",
            label: "Option A",
            rationale: "Try A",
            resourceImpact: "100 cpu_ms",
            amount: 100,
            targetId: "local-machine",
            conditionLabel: "opt-a",
          },
          {
            id: "o2",
            label: "Option B",
            rationale: "Try B",
            resourceImpact: "200 cpu_ms",
            amount: 200,
            targetId: "local-machine",
            conditionLabel: "opt-b",
          },
        ],
      };
    case "study_record_metrics":
      return { conditionLabel: "opt-a", baselineValue: 10, conditionValue: 8 };
    case "study_draft_setup":
      return {
        hypothesis: "Indexing cuts lookup latency by at least 40%",
        metric: "p95_ms",
        metricUnit: "ms",
        metricDirection: "lower_is_better",
        baselineCommand: "node bench.js --mode=scan",
        experimentCommand: "node bench.js --mode=index",
      };
    case "study_journal_add":
      return { kind: "observation", text: "Observed improvement" };
    default:
      return {};
  }
}

it.effect("refuses foreign and mixed report histories for reads, feedback and appends", () =>
  Effect.gen(function* () {
    const service = yield* Research.ResearchService;
    for (const other of [sibling, foreign]) {
      const f = yield* service.reportPublish({
        ...sample,
        threadId: other,
        projectId: shell(other).projectId,
        runId,
      });
      for (const name of ["report_read", "review_get", "report_publish"]) {
        expect(
          (yield* call(name, {
            ...(name === "report_publish" ? sample : {}),
            reportId: f.reportId,
          })).isError,
        ).toBe(true);
      }
      expect((yield* service.reportRead({ reportId: f.reportId })).version.version).toBe(1);
    }
    const old = yield* service.reportPublish({ ...sample, projectId: project, threadId: sibling });
    yield* service.reportPublish({
      ...sample,
      reportId: old.reportId,
      projectId: project,
      threadId,
    });
    for (const name of ["review_get", "report_read", "report_publish"])
      expect(
        (yield* call(name, {
          ...(name === "report_publish" ? sample : {}),
          reportId: old.reportId,
        })).isError,
      ).toBe(true);
    for (const reportId of [null, [], {}, 123, "", "x".repeat(129)]) {
      const rejected = yield* Effect.result(call("report_read", { reportId }));
      if (rejected._tag === "Failure")
        expect(rejected.failure).toMatchObject({ _tag: "InvalidParams", code: -32602 });
      else expect(rejected.success.isError).toBe(true);
    }
  }).pipe(Effect.provide(registered)),
);

it.effect(
  "requires a live thread, matching run and provider, read grant and reauthorization, and read-only threads cannot write",
  () =>
    Effect.gen(function* () {
      const principal = {
        threadId,
        providerInstanceId: ProviderInstanceId.make("codex"),
        providerSessionId: "test",
      };
      const callers: McpInvocationScope[] = [
        { ...scope, capabilities: new Set() },
        { ...scope, grantedScopes: [] },
        {
          ...scope,
          reauthorize: () =>
            Effect.fail(
              new EnvironmentAuthorizationError({
                requiredScope: "orchestration:read",
                message: "revoked",
              }),
            ),
        },
        {
          ...scope,
          thread: undefined,
          client: { sessionId: "outside", label: "client", access: "full-access" },
        },
        {
          ...scope,
          thread: { ...principal, providerInstanceId: ProviderInstanceId.make("other") },
        },
        { ...scope, thread: { ...principal, runId: RunId.make("stale") } },
      ];
      const { reauthorize: unused, ...noReauthorization } = scope;
      expect(unused).toBeDefined();
      for (const caller of [...callers, noReauthorization]) {
        for (const name of tools)
          expect((yield* call(name, validArgs(name), caller)).isError, name).toBe(true);
      }
      for (const name of [
        "report_publish",
        "card_propose",
        "study_propose_plan",
        "study_record_metrics",
        "study_journal_add",
        "study_draft_setup",
      ])
        expect((yield* call(name, validArgs(name), { ...scope, readOnly: true })).isError).toBe(
          true,
        );
      expect(
        (yield* call("compass_get", {}, { ...scope, readOnly: true })).structuredContent,
      ).toMatchObject({ projectId: project });
      expect(
        (yield* call("study_get", {}, { ...scope, readOnly: true })).structuredContent,
      ).toMatchObject({ study: null, questionV2Supported: true });
    }).pipe(Effect.provide(registered)),
);

it.effect("reads and reviews the thread's own study report but refuses to publish over it", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const service = yield* Research.ResearchService;
    const own = yield* service.reportPublish({ ...sample, projectId: project, threadId, runId });
    const other = yield* service.reportPublish({
      ...sample,
      projectId: project,
      threadId: sibling,
    });
    // A study revision needs the full allocation chain; only its existence matters here.
    yield* sql`PRAGMA foreign_keys = OFF`;
    for (const { reportId } of [own, other])
      yield* sql`INSERT INTO research_study_revisions
        VALUES (${reportId}, 1, 'authority', 'challenge', '{}', ${"a".repeat(64)}, '{}')`;
    yield* sql`PRAGMA foreign_keys = ON`;
    expect(
      (yield* call("report_read", { reportId: own.reportId })).structuredContent,
    ).toMatchObject({ markdown: sample.markdown });
    expect((yield* call("review_get", { reportId: own.reportId })).structuredContent).toMatchObject(
      { latestVersion: 1 },
    );
    expect(
      (yield* call("report_publish", { ...sample, markdown: "# Forged", reportId: own.reportId }))
        .isError,
    ).toBe(true);
    expect((yield* service.reportRead({ reportId: own.reportId })).markdown).toBe(sample.markdown);
    for (const name of ["report_read", "review_get"])
      expect((yield* call(name, { reportId: other.reportId })).isError, name).toBe(true);
  }).pipe(Effect.provide(registered)),
);

const seedStudy = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at) VALUES (${project},'Proj','/tmp/proj','[]','2026-01-01','2026-01-01')`;
  yield* sql`INSERT INTO research_job_accounts(project_id,authority_id,unit,capacity) VALUES (${project},'auth-1','cpu_ms',5000)`;
  yield* sql`INSERT INTO research_study_targets(target_id,project_id,label,mode,enrollment_generation,enrollment_digest,public_key_pem,private_key_pem,config_json,created_at)
        VALUES ('local-machine',${project},'Local','local',1,${"a".repeat(64)},'','','{"allowed":true,"runtimes":["node-26","sh"],"data":["local-workspace"],"slots":2,"cpuMilli":2000,"ramBytes":1073741824,"wallMs":30000,"tier":1,"estimateMs":null,"sshHost":null,"sshPort":null}',1000)`;
  yield* sql`INSERT INTO research_studies(study_id,project_id,thread_id,authority_id,owner_session_id,hypothesis,metric,metric_unit,metric_direction,baseline_command,experiment_command,follow_up_command,allowed_targets_json,budget_unit,budget_ceiling,expires_at,policy,coordinator_mode,coordinator_status,coordinator_epoch,workspace_mode,samples,report_id,direction_revision,status,locale,created_at,updated_at)
        VALUES ('study_mcp_1',${project},${threadId},'auth-1','sess-1','Batching reduces latency','latency_ms','ms','lower_is_better','echo latency_ms=20','echo latency_ms=12',NULL,'["local-machine"]','cpu_ms',5000,9999999999999,'fast-result','local','active',1,'worktree',3,NULL,0,'awaiting_plan','en',1000,1000)`;

  yield* sql`INSERT INTO research_allocation_offers VALUES('auth-1','test',${project},'cpu_ms',5000,1000,2000,'verifier',1100,'sess-1')`;
  yield* sql`INSERT INTO research_allocation_owners VALUES ('auth-1',${project},'cpu_ms','sess-1','person',1100)`;
  return sql;
});

it.effect(
  "keeps pending decisions and recent context in a compact study brief and expands selected history since a timestamp",
  () =>
    Effect.gen(function* () {
      const sql = yield* seedStudy;
      const studyId = "study_mcp_1";
      const tail = "x".repeat(4093) + "end";
      for (let n = 1; n <= 12; n++) {
        yield* call("study_propose_plan", validArgs("study_propose_plan"));
        const createdAt = n * 1000;
        const entry = { entryId: "e" + n, createdAt, kind: "note", text: "z".repeat(2000) };
        yield* sql`INSERT INTO research_study_entries VALUES (${studyId},${entry.entryId},${JSON.stringify(entry)},${createdAt})`;
        yield* sql`INSERT INTO research_study_runs(
        run_id,study_id,project_id,authority_id,question_id,job_id,attempt_id,dispatch_id,operation_key,
        target_id,target_mode,policy,placement_reason,condition_label,command,status,execution,
        baseline_value,condition_value,unit,stdout_tail,stderr_tail,started_at,finished_at)
        SELECT ${"run-" + n},study_id,project_id,authority_id,question_id,'job','attempt','dispatch','op',
        'local-machine','local','fast-result','Local','batch','echo','completed','completed',
        20,12,'ms',${tail},${tail},${createdAt},${createdAt} FROM research_questions_v2 WHERE status='open'`;
        yield* sql`UPDATE research_questions_v2 SET status='confirmed' WHERE status='open'`;
      }
      yield* call("study_propose_plan", {
        ...validArgs("study_propose_plan"),
        question: "Which batch?",
      });
      yield* sql`UPDATE research_questions_v2 SET updated_at=12000 WHERE status='open'`;
      const readStudy = (input: Record<string, unknown>) =>
        call("study_get", input).pipe(
          Effect.flatMap((result) => decodeStudy(result.structuredContent)),
        );
      const response = yield* call("study_get", { studyId });
      expect(Buffer.byteLength(JSON.stringify(response.structuredContent))).toBeLessThan(6144);
      const brief = yield* decodeStudy(response.structuredContent);
      expect(brief).toMatchObject({
        account: { available: 5000 },
        coordinator: { status: "active" },
        questions: [
          { status: "open", question: "Which batch?", options: [{ id: "o1" }, { id: "o2" }] },
        ],
        runs: expect.arrayContaining([
          expect.objectContaining({
            runId: "run-12",
            stdoutTail: expect.stringMatching(/^x{1,256}end$/),
          }),
          expect.objectContaining({ runId: "run-1", status: "completed", conditionValue: 12 }),
        ]),
        journal: expect.arrayContaining([expect.objectContaining({ entryId: "e12" })]),
      });
      expect(brief.runs).toHaveLength(12);
      expect(brief.runs[0]?.runId).toBe("run-12");
      expect(brief.runs[1]).not.toHaveProperty("stdoutTail");
      expect(brief.journal).toHaveLength(3);
      const since = "1970-01-01T00:00:12Z";
      expect(yield* readStudy({ include: ["full"], since })).toMatchObject({
        questions: [{ question: "Which batch?" }],
        targets: [],
        runs: [{ runId: "run-12", stdoutTail: tail, stderrTail: tail, jobId: "job" }],
        journal: [{ entryId: "e12", text: "z".repeat(2000) }],
      });
      const expanded = yield* readStudy({ include: ["questions", "targets"] });
      expect((yield* readStudy({ include: ["journal"] })).journal).toHaveLength(12);
      expect(expanded.questions).toHaveLength(13);
      expect(expanded.targets).toMatchObject([{ slots: 2 }]);
      expect(expanded.runs).toEqual(brief.runs);
      expect(yield* readStudy({ include: ["runs"], since })).toMatchObject({
        runs: [{ runId: "run-12", stderrTail: tail }],
      });
      expect(yield* Effect.result(call("study_get", { since: "yesterday" }))).toMatchObject({
        _tag: "Failure",
        failure: { _tag: "InvalidParams" },
      });
    }).pipe(Effect.provide(registered)),
);

it.effect("answers a matching study revision without the brief until the study changes", () =>
  Effect.gen(function* () {
    const sql = yield* seedStudy;
    const studyId = "study_mcp_1";
    const read = (input: Record<string, unknown> = {}) =>
      call("study_get", input).pipe(
        Effect.flatMap((result) => decodeStudy(result.structuredContent)),
      );
    yield* call("study_propose_plan", validArgs("study_propose_plan"));
    let current = (yield* read()).revision;
    expect(current).toMatch(/^[0-9a-f]{16}$/);
    expect((yield* read({ studyId })).revision).toBe(current);

    const insertRun = sql`INSERT INTO research_study_runs(
      run_id,study_id,project_id,authority_id,question_id,job_id,attempt_id,dispatch_id,operation_key,
      target_id,target_mode,policy,placement_reason,condition_label,command,status,execution,started_at)
      SELECT 'run-1',study_id,project_id,authority_id,question_id,'job','attempt','dispatch','op',
      'local-machine','local','fast-result','Local','batch','echo','running','running',1000
      FROM research_questions_v2`;
    const changes: ReadonlyArray<readonly [string, Effect.Effect<unknown, SqlError>]> = [
      ["run started", insertRun],
      ["run output", sql`UPDATE research_study_runs SET stdout_tail='step 1'`],
      ["run progress", sql`UPDATE research_study_runs SET live_progress_json='{}'`],
      [
        "run finished",
        sql`UPDATE research_study_runs SET status='completed', condition_value=12, finished_at=2000`,
      ],
      ["question status", sql`UPDATE research_questions_v2 SET status='confirmed'`],
      [
        "journal entry",
        sql`INSERT INTO research_study_entries VALUES (${studyId},'e1','{"entryId":"e1","createdAt":1000,"kind":"note","text":"Seen"}',1000)`,
      ],
      ["study without a new timestamp", sql`UPDATE research_studies SET auto_review=1-auto_review`],
      ["budget", sql`UPDATE research_job_accounts SET capacity=4000`],
    ];
    const seen = new Set([current]);
    for (const [change, apply] of changes) {
      yield* apply;
      const changed = yield* read({ ifRevision: current });
      expect(seen, change).not.toContain(changed.revision);
      expect(changed.study?.studyId, change).toBe(studyId);
      current = changed.revision;
      seen.add(current);
      const unchanged = yield* call("study_get", { ifRevision: current });
      expect(unchanged.isError, change).toBe(false);
      expect(unchanged.structuredContent, change).toEqual({
        unchanged: true,
        revision: current,
        studyId,
      });
      yield* decodeUnchanged(unchanged.structuredContent);
      expect(Buffer.byteLength(JSON.stringify(unchanged.structuredContent))).toBeLessThan(120);
    }

    const full = yield* read({ include: ["full"], ifRevision: current });
    expect(full.runs).toMatchObject([{ runId: "run-1", jobId: "job" }]);
    expect(
      (yield* call("study_get", { include: ["full"], ifRevision: full.revision }))
        .structuredContent,
    ).toMatchObject({ unchanged: true });
    expect((yield* read({ include: ["runs", "journal"] })).revision).toBe(
      (yield* read({ include: ["journal", "runs", "runs"] })).revision,
    );
  }).pipe(Effect.provide(registered)),
);

it.effect("reads inclusive lines and publishes only against the latest owned report hash", () =>
  Effect.gen(function* () {
    const first = yield* decodeReport(
      (yield* call("report_publish", { title: "Trial", markdown: "first\nsecond\nthird" }))
        .structuredContent,
    );
    const { reportId, sha256: baseSha256 } = first;
    const edit = { startLine: 2, endLine: 2, replacement: "A\nB" };
    const patch = { reportId, baseSha256, edits: [edit] };
    for (const input of [
      { baseSha256, edits: [edit] },
      { reportId, markdown: "full text without a title" },
      { ...patch, edits: [edit, edit] },
      { ...patch, ...sample },
      { reportId, edits: [edit] },
      { reportId, baseSha256 },
    ]) {
      expect((yield* call("report_publish", input)).isError).toBe(true);
    }
    expect((yield* call("report_publish", patch)).structuredContent).toMatchObject({
      version: 2,
      title: "Trial",
      threadId,
      runId,
    });
    const stale = yield* call("report_publish", patch);
    expect(stale.isError).toBe(true);
    expect(stale.content[0]).toMatchObject({ text: expect.stringContaining("baseSha256") });
    expect(
      (yield* call("report_read", { reportId, lineStart: 2, lineEnd: 3 })).structuredContent,
    ).toMatchObject({
      markdown: "A\nB",
      totalLines: 4,
      truncated: true,
      version: { version: 2 },
    });
  }).pipe(Effect.provide(registered)),
);

it.effect(
  "lets an active thread agent read a study, propose distinct options, record structured metrics, and append journal entries",
  () =>
    Effect.gen(function* () {
      const sql = yield* seedStudy;
      const initial = yield* call("study_get");
      expect(initial.isError).toBe(false);
      expect(initial.structuredContent).toMatchObject({
        study: { studyId: "study_mcp_1", workspaceMode: "worktree", samples: 3 },
        account: { available: 5000 },
      });

      const siblingScope = { ...scope, thread: { ...scope.thread!, threadId: sibling } };
      for (const other of [
        siblingScope,
        { ...scope, environmentId: EnvironmentId.make("other") },
      ]) {
        for (const query of [{}, { studyId: "study_mcp_1" }]) {
          expect((yield* call("study_get", query, other)).structuredContent).toMatchObject({
            study: null,
          });
          for (const name of ["study_journal_add", "study_record_metrics", "study_propose_plan"]) {
            expect((yield* call(name, { ...validArgs(name), ...query }, other)).isError).toBe(true);
          }
        }
      }
      for (const kind of ["keep", "revise", "defer"]) {
        expect(
          yield* Effect.result(call("study_journal_add", { kind, text: "AI decision" })),
        ).toMatchObject({ _tag: "Failure", failure: { _tag: "InvalidParams" } });
      }
      expect(
        (yield* call("study_journal_add", { kind: "note", text: "Cross-study", runId: "missing" }))
          .isError,
      ).toBe(true);
      const drafted = yield* call("study_draft_setup", {
        question: "Why is search slow on 100k rows?",
        hypothesis: "B-tree index reduces p95 lookup latency below 5 ms",
        metric: "p95_ms",
        metricUnit: "ms",
        metricDirection: "lower_is_better",
        baselineCommand: "node bench.js --scan",
        experimentCommand: "node bench.js --btree",
        workspaceMode: "worktree",
        samples: "3",
        rationale: "Isolates scan vs B-tree on identical 100k dataset",
        assumptions: ["Dataset fits in memory"],
      });
      expect(drafted.isError).toBe(false);
      expect(drafted.structuredContent).toMatchObject({
        saved: true,
        metric: "p95_ms",
        workspaceMode: "worktree",
        samples: "3",
      });

      const readDraft = (scopeKey: string) =>
        getWorkspaceState({ projectId: project, kind: "setup_draft", scopeKey });
      const ownDraft = yield* readDraft(threadId);
      expect(ownDraft.payloadJson).toContain("node bench.js --scan");
      expect(ownDraft.payloadJson).not.toContain("allowLocal");
      expect((yield* readDraft(sibling)).payloadJson).toBeNull();
      expect((yield* readDraft("")).payloadJson).toBe(JSON.stringify({ threadId }));

      const proposed = yield* call("study_propose_plan", {
        question: "Choose batch size experiment",
        summary: "Compare batch=16 vs batch=64 in isolated worktree.",
        choices: [
          {
            id: "batch16",
            label: "Batch 16",
            rationale: "Lower tail latency",
            resourceImpact: "500 cpu_ms",
            recommended: true,
            amount: 500,
            targetId: "local-machine",
            commandOverride: "python bench.py --batch 16",
            conditionLabel: "batch-16",
          },
          {
            id: "batch64",
            label: "Batch 64",
            rationale: "Higher throughput",
            resourceImpact: "800 cpu_ms",
            amount: 800,
            targetId: "local-machine",
            commandOverride: "python bench.py --batch 64",
            conditionLabel: "batch-64",
          },
        ],
      });
      expect(proposed.isError).toBe(false);
      expect(proposed.structuredContent).toMatchObject({
        studyId: "study_mcp_1",
        status: "open",
        options: [
          expect.objectContaining({ id: "batch16", commandOverride: "python bench.py --batch 16" }),
          expect.objectContaining({ id: "batch64", commandOverride: "python bench.py --batch 64" }),
        ],
      });

      const overBudget = yield* call("study_propose_plan", {
        question: "Too expensive",
        choices: [
          {
            id: "o1",
            label: "Huge",
            rationale: "Exceeds budget",
            resourceImpact: "99999",
            amount: 99999,
            targetId: "local-machine",
            conditionLabel: "huge",
          },
          {
            id: "o2",
            label: "Wrap",
            rationale: "Stop",
            resourceImpact: "0",
            amount: 0,
            targetId: "local-machine",
            conditionLabel: "wrap-up",
          },
        ],
      });
      expect(overBudget.isError).toBe(true);

      const recorded = yield* call("study_record_metrics", {
        conditionLabel: "batch-16",
        baselineValue: 20,
        conditionValue: 12,
        unit: "ms",
        samples: [11, 12, 13],
        summary: "Consistent 40% reduction across 3 samples",
      });
      expect(recorded.isError).toBe(false);
      expect(recorded.structuredContent).toMatchObject({
        studyId: "study_mcp_1",
        unitsComparable: true,
        delta: -8,
        sampleCount: 3,
        stdDev: 1,
        assessment: "supported",
      });

      const noted = yield* call("study_journal_add", {
        kind: "checkpoint",
        text: "Locked batch-16 baseline before testing batch-64",
        citation: "bench.py:42",
      });
      expect(noted.isError).toBe(false);
      expect(noted.structuredContent).toMatchObject({
        kind: "checkpoint",
        source: "agent-run:current-run · bench.py:42",
      });

      for (const status of ["running", "paused", "declined", "completed"]) {
        yield* sql`UPDATE research_studies SET status=${status} WHERE study_id='study_mcp_1'`;
        expect((yield* call("study_propose_plan", validArgs("study_propose_plan"))).isError).toBe(
          true,
        );
        expect(
          yield* sql`SELECT status FROM research_studies WHERE study_id='study_mcp_1'`,
        ).toMatchObject([{ status }]);
      }
      const after = yield* call("study_get");
      expect((after.structuredContent as { journal?: unknown[] }).journal?.length).toBe(2);
    }).pipe(Effect.provide(registered)),
);

it.effect("searches personal research only with a live read grant for this agent", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at) VALUES ('past','Past','/past','[]','t','t')`;
    yield* sql`INSERT INTO research_evidence VALUES ('observed','past',NULL,NULL,'{}','p95 35ms','t')`;
    const grant: McpInvocationScope = {
      ...scope,
      capabilities: new Set(["memory", "orchestration"]),
      grantedScopes: ["orchestration:read", "memory:read"],
      memoryPolicy: { grant: "read", policyEpoch: 1 },
    };
    const input = { query: "p95" };
    expect((yield* call("memory_search", input, grant)).structuredContent).toMatchObject({
      hits: [{ id: "observed", projectId: "past" }],
    });
    let checks = 0;
    const revoked: McpInvocationScope = {
      ...grant,
      reauthorize: (scopes) =>
        scopes.includes("memory:read") && ++checks > 1
          ? Effect.fail(
              new EnvironmentAuthorizationError({
                requiredScope: "memory:read",
                message: "revoked",
              }),
            )
          : Effect.void,
    };
    expect((yield* call("memory_search", input, revoked)).isError).toBe(true);
    for (const caller of [
      scope,
      { ...grant, memoryPolicy: { grant: "none" as const, policyEpoch: 1 } },
      { ...grant, thread: { ...scope.thread!, subagent: true } },
    ]) {
      expect((yield* call("memory_search", input, caller)).isError).toBe(true);
    }
  }).pipe(Effect.provide(registered)),
);
