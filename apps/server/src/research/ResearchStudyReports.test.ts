import { assert, it } from "@effect/vitest";
import { ProjectId, StudyRead } from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { EnvironmentAuth } from "../auth/EnvironmentAuth.ts";
import { SocketSession } from "../auth/SessionSocketLifetime.ts";
import { app, dbFile, host, project, projectId, rows } from "./ResearchAllocation.testkit.ts";
import {
  publishStudyRevision,
  classifyStudy,
  renderStudyMarkdown,
  studyReportTitle,
} from "./ResearchStudyReports.ts";
import { makeResearchRpcHandlers } from "./ResearchRpcHandlers.ts";
import { ResearchService } from "./ResearchService.ts";
import {
  seedStudy,
  pairReader,
  measured,
  missing,
  evidence,
} from "./ResearchStudyReports.testkit.ts";
import { RESEARCH_WS_METHODS } from "@ntpo/contracts";
import * as RpcTest from "effect/rpc/RpcTest";
import * as Layer from "effect/Layer";
import * as RpcAuthorization from "../auth/RpcAuthorization.ts";
import { RpcInstrumentation } from "../observability/RpcInstrumentation.ts";
import { ServerWsResearchRpcGroup } from "./ResearchRpcHandlers.ts";

const decodeRead = Schema.decodeEffect(StudyRead);

it("separates process success, study checks, comparable measurements and replication", () => {
  assert.equal(classifyStudy(measured).assessment, "supported");
  assert.equal(classifyStudy({ ...measured, execution: "not_started" }).assessment, "unassessed");
  assert.equal(classifyStudy(missing).assessment, "inconclusive");
  assert.equal(
    classifyStudy({
      ...measured,
      checks: [
        { name: "Consistency", status: "failed", evaluator: "check-v1", source: "condition" },
      ],
    }).assessment,
    "inconclusive",
  );
  const row = measured.comparison.condition;
  assert.isNotNull(row);
  if (row)
    for (const changes of [{ unit: "s" }, { inputVersion: "other" }, { value: null }])
      assert.isFalse(
        classifyStudy({
          ...measured,
          comparison: { ...measured.comparison, condition: { ...row, ...changes } },
        }).comparable,
      );
  assert.equal(measured.replication, "not_requested");
});
const client = Effect.gen(function* () {
  const handlers = yield* makeResearchRpcHandlers();
  return yield* RpcTest.makeClient(ServerWsResearchRpcGroup).pipe(
    Effect.provide(
      Layer.mergeAll(
        ServerWsResearchRpcGroup.toLayer(handlers),
        RpcAuthorization.layer(["orchestration:read"]),
        Layer.succeed(
          RpcInstrumentation,
          RpcInstrumentation.of((effect) => effect),
        ),
      ),
    ),
  );
});
it.effect(
  "scoped reads preserve corrections, validate evidence bindings and refuse session replacement or revocation",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      yield* Effect.gen(function* () {
        yield* project;
        const { person, scope, challenge, first, latest } = yield* seedStudy(projectId);
        const view = yield* client.pipe(Effect.provideService(SocketSession, person));
        const read = view[RESEARCH_WS_METHODS.reportRead];
        const doc = {
          reportId: latest.shell.reportId,
          version: 5,
          study: { schema: 1 as const, projectId, shellDigest: latest.shell.sha256 },
        };
        const generic = yield* read({ reportId: doc.reportId });
        assert.isUndefined(generic.study);
        assert.equal(generic.version.title, measured.question);
        assert.include(generic.markdown, measured.question);
        const current = (yield* read(doc)).study;
        assert.equal(current?.assessment, "supported");
        assert.equal(current?.proposal.accounting, "queued");
        assert.equal(current?.history.length, 5);
        assert.equal(
          (yield* read({
            ...doc,
            version: 1,
            study: { ...doc.study, shellDigest: first.shell.sha256 },
          })).study?.assessment,
          "inconclusive",
        );
        for (const [version, assessment, comparable] of [
          [2, "unassessed", false],
          [3, "inconclusive", false],
          [4, "inconclusive", false],
        ] as const) {
          const archived = current?.history.find((h) => h.version === version);
          if (!archived) throw Error("Revision missing");
          const item = (yield* read({
            ...doc,
            version,
            study: { ...doc.study, shellDigest: archived.shellDigest },
          })).study;
          assert.equal(item?.assessment, assessment);
          assert.equal(item?.comparable, comparable);
        }
        const research = yield* ResearchService;
        assert.isTrue(
          yield* Effect.isFailure(
            research.reportPublish({
              projectId,
              reportId: doc.reportId,
              title: "Substituted",
              markdown: "Unexpected correction",
            }),
          ),
        );
        const ref = {
          id: "baseline",
          attempt: "fixture-baseline",
          digest: measured.sources[0]!.digest,
          reportDigest: latest.digest,
        };
        const details = (r: typeof ref) => read({ ...doc, study: { ...doc.study, evidence: r } });
        assert.equal((yield* details(ref)).study?.evidenceText, evidence[0]!.text);
        for (const alter of [
          { id: "condition" },
          { attempt: "other" },
          { digest: "0".repeat(64) },
          { reportDigest: first.digest },
        ])
          assert.isTrue(yield* Effect.isFailure(details({ ...ref, ...alter })));
        assert.isTrue(
          yield* Effect.isFailure(
            read({ ...doc, study: { ...doc.study, projectId: ProjectId.make("foreign") } }),
          ),
        );
        assert.isTrue(yield* Effect.isFailure(read({ ...doc, version: 1 })));
        for (const id of ["../file", "https://example.invalid", "javascript:x"])
          assert.isTrue(
            yield* Effect.isFailure(decodeRead({ ...doc.study, evidence: { ...ref, id } })),
          );
        for (const interpretation of ["<script>alert(1)</script>", "x".repeat(1025)])
          assert.isTrue(
            yield* Effect.isFailure(
              publishStudyRevision(scope, challenge.id, { ...measured, interpretation }, evidence),
            ),
          );
        assert.isTrue(
          yield* Effect.isFailure(
            publishStudyRevision(scope, challenge.id, measured, [
              { id: "baseline", text: "substitution" },
            ]),
          ),
        );
        assert.isTrue(
          yield* Effect.isFailure(
            publishStudyRevision(
              scope,
              challenge.id,
              { ...measured, replication: "requested" },
              evidence,
            ),
          ),
        );
        const auth = yield* EnvironmentAuth;
        const other = yield* pairReader;
        const pairedSecond = yield* client.pipe(Effect.provideService(SocketSession, other.person));
        const sharedDoc = yield* pairedSecond[RESEARCH_WS_METHODS.reportRead](doc);
        assert.equal(sharedDoc.study?.digest, latest.digest);
        const searchHits = yield* pairedSecond[RESEARCH_WS_METHODS.reportSearch]({
          projectId,
          reportId: doc.reportId,
          query: measured.question.slice(0, 12),
        });
        assert.isAbove(searchHits.hits.length, 0);
        assert.isTrue(searchHits.hits.every((h) => h.section));
        const evidenceOnlySearch = yield* pairedSecond[RESEARCH_WS_METHODS.reportSearch]({
          projectId,
          reportId: doc.reportId,
          query: evidence[0]!.text,
        });
        assert.equal(evidenceOnlySearch.hits.length, 0);
        yield* auth.revokeSession(person.sessionId);
        assert.isTrue(yield* Effect.isFailure(details(ref)));
        assert.isTrue(yield* Effect.isFailure(read({ reportId: doc.reportId })));
        assert.isTrue(
          yield* Effect.isFailure(view[RESEARCH_WS_METHODS.reviewGet]({ reportId: doc.reportId })),
        );
        assert.equal((yield* rows).claimed, 0);
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.provide(host)),
);

it("titles a study report with its question, cut at a word when it is long", () => {
  assert.equal(studyReportTitle("  Does   indexing\nhelp?  "), "Does indexing help?");
  const long =
    "Does adding a covering index on the orders table shorten p95 lookup time, under the nightly batch load";
  const title = studyReportTitle(long);
  assert.isAtMost(Array.from(title).length, 80);
  assert.isTrue(title.endsWith("…"));
  assert.isTrue(long.startsWith(title.slice(0, -1)));
  assert.notMatch(title, /[\s,]…$/u);
});

it("renders sample spread and secondary guardrail metrics in markdown", () => {
  const md = renderStudyMarkdown(
    {
      ...measured,
      comparison: {
        ...measured.comparison,
        baseline: measured.comparison.baseline
          ? {
              ...measured.comparison.baseline,
              stdDev: 0.4,
              sampleCount: 3,
              samples: [10, 10.4, 10.8],
            }
          : null,
      },
      secondaryMetrics: [
        {
          metric: "accuracy",
          unit: "%",
          baseline: 80.1,
          condition: 76.5,
          guardrail: { operator: ">=", threshold: 77.7, passed: false },
        },
      ],
    },
    2,
  );
  assert.include(md, "±0.4 (n=3)");
  assert.include(md, "## Secondary Metrics");
  assert.include(md, "| accuracy | 80.1 | 76.5 | % | ≥ 77.7: failed |");
  assert.notInclude(md, "Statistical summary:");

  const withStats = renderStudyMarkdown(
    {
      ...measured,
      comparison: {
        ...measured.comparison,
        baseline: measured.comparison.baseline
          ? {
              ...measured.comparison.baseline,
              value: 100,
              stdDev: 4,
              sampleCount: 5,
              samples: [95, 98, 100, 102, 105],
            }
          : null,
        condition: measured.comparison.condition
          ? {
              ...measured.comparison.condition,
              value: 80,
              stdDev: 3,
              sampleCount: 5,
              samples: [76, 78, 80, 82, 84],
            }
          : null,
      },
    },
    3,
  );
  assert.include(withStats, "Statistical summary: 95% CI");
  assert.include(withStats, "Welch p < 0.001");
  assert.include(withStats, "Hedges' g =");
});

it("withholds statistics and the verdict when a check failed, and escapes table cells", () => {
  const { baseline, condition } = measured.comparison;
  if (!baseline || !condition) throw Error("fixture");
  const stats = { stdDev: 1, sampleCount: 5 };
  const material = {
    ...measured,
    comparison: {
      ...measured.comparison,
      baseline: { ...baseline, ...stats, condition: "a|b" },
      condition: { ...condition, ...stats, condition: "c\\|d" },
    },
  };
  const passed = renderStudyMarkdown(material, 1);
  assert.include(passed, "Assessment: supported");
  assert.include(passed, "Statistical summary:");
  assert.include(passed, "| a\\|b |");
  assert.include(passed, "| c\\\\\\|d |");
  for (const change of [
    { checks: measured.checks.map((check) => ({ ...check, status: "failed" as const })) },
    { execution: "failed" as const },
    {
      comparison: {
        ...material.comparison,
        condition: { ...material.comparison.condition, inputVersion: "other" },
      },
    },
  ]) {
    const md = renderStudyMarkdown({ ...material, ...change }, 1);
    assert.include(md, "Assessment: inconclusive");
    assert.notInclude(md, "Statistical summary:");
  }
});
