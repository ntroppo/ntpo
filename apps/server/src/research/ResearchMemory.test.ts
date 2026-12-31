// @effect-diagnostics nodeBuiltinImport:off - create temporary symlink fixtures for archiveSummaries.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import { archiveSummaries, desktopArchiveRoot } from "./workbench/archiveMemory.ts";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as Sqlite from "../persistence/Sqlite.ts";
import { makeMemorySearch } from "./ResearchMemory.ts";

it.effect(
  "ranks live facts across projects, preserves citations, and skips withdrawals and deleted projects",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const search = makeMemorySearch(sql, "/test-no-archive");
      for (const id of ["a", "b", "c"])
        yield* sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at) VALUES (${id},${id},${"/" + id},'[]','t','t')`;
      yield* sql`UPDATE projection_projects SET deleted_at='t' WHERE project_id='c'`;
      yield* sql`INSERT INTO research_evidence VALUES
    ('e','a',NULL,'run-7','{"summary":"p95 감소"}','응답 시간 50ms','2026-04-03'),
    ('gone','c',NULL,NULL,'{}','응답 시간','2026-04-06')`;
      yield* sql`INSERT INTO research_decisions VALUES ('d','b',NULL,NULL,'응답 지표','{"label":"p95","rationale":"tail latency"}','[{"kind":"statement","text":"고정"}]','locked','2026-04-04',NULL)`;
      yield* sql`INSERT INTO research_reports VALUES ('report','b','t')`;
      yield* sql`INSERT INTO research_report_versions VALUES ('report',2,'Latency','# Title

응답 분석

## 재현 조건

body-only','digest',10,NULL,NULL,'2026-04-02')`;
      const result = yield* search({ query: "응답 시간" });
      expect(result.hits.map((h) => h.id)).toEqual(["e", "d", "report@2"]);
      expect(result.hits[0]).toMatchObject({
        runId: "run-7",
        projectId: "a",
        visibility: "personal",
      });
      expect(result.hits[1]).toMatchObject({ projectId: "b", rules: [{ text: "고정" }] });
      expect(result.hits[2]).toMatchObject({
        version: 2,
        reportId: "report",
        text: "Latency · 응답 분석 · 재현 조건",
      });
      expect((yield* search({ query: "p95", limit: 1 })).hits).toHaveLength(1);
      expect((yield* search({ query: "고정" })).hits[0]?.id).toBe("d");
      yield* sql`UPDATE research_decisions SET status='withdrawn',withdrawn_at='t' WHERE decision_id='d'`;
      expect((yield* search({ query: "응답", factsOnly: true })).hits.map((h) => h.id)).toEqual([
        "e",
      ]);
      expect((yield* search({ query: "재현" })).hits[0]?.version).toBe(2);
    }).pipe(Effect.provide(Sqlite.layerMemory)),
);

it.effect(
  "returns finished study runs, journal decisions and study reports without a desktop archive",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const search = makeMemorySearch(sql, undefined);
      yield* sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at) VALUES ('q','추론 속도','/q','[]','t','t')`;
      // Study rows normally hang off an allocation chain that this read path never joins.
      yield* sql`PRAGMA foreign_keys = OFF`;
      for (const [study, thread, report] of [
        ["s1", null, "study-report"],
        ["s2", "gone-thread", null],
      ])
        yield* sql`INSERT INTO research_studies(study_id,project_id,thread_id,authority_id,owner_session_id,hypothesis,metric,metric_unit,metric_direction,baseline_command,experiment_command,allowed_targets_json,budget_unit,budget_ceiling,expires_at,policy,coordinator_mode,coordinator_status,report_id,status,locale,created_at,updated_at)
          VALUES (${study},'q',${thread},'auth','sess','배치를 키우면 지연이 줄어든다','latency_ms','ms','lower_is_better','a','b','[]','cpu_ms',10,0,'fast-result','local','active',${report},'completed','ko',0,0)`;
      const entries = [
        ["s1", "initial", { kind: "question", text: "배치 크기가 지연에 주는 영향은?" }],
        ["s1", "n1", { kind: "note", text: "배치 64에서 지연이 메모리 부족으로 튀었어요" }],
        ["s1", "k1", { kind: "keep", text: "지연 비교는 배치 32로 고정해요" }],
        ["s1", "t1", { kind: "title", text: "지연 실험" }],
        ["s1", "o1", { kind: "observation", text: "agent 지연 측정", source: "agent-run:agent-1" }],
        ["s2", "n2", { kind: "note", text: "삭제된 대화의 지연 메모" }],
      ] as const;
      for (const [study, entry, body] of entries)
        yield* sql`INSERT INTO research_study_entries VALUES (${study},${entry},${JSON.stringify({ entryId: entry, createdAt: 1766000000000, ...body })},1766000000000)`;
      yield* sql`INSERT INTO research_evidence VALUES ('agent-e','q',NULL,'agent-1','{}','agent 지연 측정','2025-12-17T19:33:20.000Z')`;
      for (const [run, status, baseline, condition] of [
        ["run-a", "completed", 200, 182],
        ["run-b", "running", 200, 150],
        ["run-c", "stopped", null, null],
      ] as const)
        yield* sql`INSERT INTO research_study_runs(run_id,study_id,project_id,authority_id,question_id,job_id,attempt_id,dispatch_id,operation_key,target_id,target_mode,policy,placement_reason,condition_label,command,status,execution,baseline_value,condition_value,unit,started_at,finished_at)
          VALUES (${run},'s1','q','auth',${"question-" + run},'j','a','d','o','local','local','fast-result','p','batch 32','cmd',${status},'completed',${baseline},${condition},'ms',1766000000000,1766000001000)`;
      yield* sql`INSERT INTO research_reports VALUES ('study-report','q','t')`;
      yield* sql`INSERT INTO research_report_versions VALUES ('study-report',1,'배치 지연 보고서','# 배치 지연 보고서

배치 32가 가장 빨랐어요','digest',10,NULL,NULL,'2026-04-02')`;
      yield* sql`INSERT INTO research_study_revisions VALUES ('study-report',1,'auth','challenge','{}',${"a".repeat(64)},'{}')`;
      yield* sql`PRAGMA foreign_keys = ON`;

      const result = yield* search({ query: "지연은", limit: 30 });
      expect(result.localOnly).toBe(true);
      const byId = new Map(result.hits.map((hit) => [hit.id, hit]));
      expect([...byId.keys()].toSorted()).toEqual(
        ["agent-e", "run-a", "run-c", "s1:k1", "s1:n1", "study-report@1"].toSorted(),
      );
      expect(byId.get("run-a")).toMatchObject({
        kind: "result",
        studyId: "s1",
        runId: "run-a",
        projectTitle: "추론 속도",
        recordedAt: "2025-12-17T19:33:21.000Z",
        text: "배치 크기가 지연에 주는 영향은? · 배치를 키우면 지연이 줄어든다 · batch 32: latency_ms=182 ms vs baseline 200 ms (delta -18) [가설 지지]",
      });
      expect(byId.get("run-c")?.text).toMatch(/batch 32: latency_ms \[중단됨\]$/);
      expect(byId.get("s1:k1")).toMatchObject({ kind: "decision", studyId: "s1" });
      expect(byId.get("s1:n1")).toMatchObject({ kind: "result", studyId: "s1" });
      expect(byId.get("study-report@1")).toMatchObject({ kind: "report", studyId: "s1" });
      expect(
        (yield* search({ query: "지연", factsOnly: true, limit: 30 })).hits.map((h) => h.kind),
      ).not.toContain("report");
    }).pipe(Effect.provide(Sqlite.layerMemory)),
);

it.effect(
  "returns a completed run once and falls back to the study when its log is deleted or disabled",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const search = makeMemorySearch(sql, undefined);
      yield* sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at) VALUES ('q','추론 속도','/q','[]','t','t')`;
      // Study rows normally hang off an allocation chain that this read path never joins.
      yield* sql`PRAGMA foreign_keys = OFF`;
      yield* sql`INSERT INTO research_studies(study_id,project_id,thread_id,authority_id,owner_session_id,hypothesis,metric,metric_unit,metric_direction,baseline_command,experiment_command,allowed_targets_json,budget_unit,budget_ceiling,expires_at,policy,coordinator_mode,coordinator_status,report_id,status,locale,created_at,updated_at)
          VALUES ('s1','q',NULL,'auth','sess','배치를 키우면 지연이 줄어든다','latency_ms','ms','lower_is_better','a','b','[]','cpu_ms',10,0,'fast-result','local','active',NULL,'completed','ko',0,0)`;
      yield* sql`INSERT INTO research_study_runs(run_id,study_id,project_id,authority_id,question_id,job_id,attempt_id,dispatch_id,operation_key,target_id,target_mode,policy,placement_reason,condition_label,command,status,execution,baseline_value,condition_value,unit,started_at,finished_at)
          VALUES ('run-a','s1','q','auth','question-a','j','a','d','o','local','local','fast-result','p','batch 32','cmd','completed','completed',200,182,'ms',1766000000000,1766000001000)`;
      yield* sql`PRAGMA foreign_keys = ON`;
      yield* sql`INSERT INTO research_experiment_log(entry_id,project_id,run_id,verdict,title,created_at,updated_at)
        VALUES ('entry','q','run-a','success','batch 32','t','t')`;
      yield* sql`INSERT INTO research_experiment_log_settings VALUES ('q',1,'t')`;
      const ids = search({ query: "batch 32" }).pipe(
        Effect.map(({ hits }) => hits.map((h) => h.id)),
      );
      expect(yield* ids).toEqual(["experiment:entry"]);
      yield* sql`UPDATE research_experiment_log SET deleted_at='t'`;
      expect(yield* ids).toEqual(["run-a"]);
      yield* sql`UPDATE research_experiment_log SET deleted_at=NULL`;
      yield* sql`UPDATE research_experiment_log_settings SET auto_inject=0`;
      expect(yield* ids).toEqual(["run-a"]);
    }).pipe(Effect.provide(Sqlite.layerMemory)),
);

it.effect("hides experiment logs linked to a deleted thread from memorySearch", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const search = makeMemorySearch(sql, undefined);
    yield* sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at) VALUES ('q','추론 속도','/q','[]','t','t')`;
    yield* sql`PRAGMA foreign_keys = OFF`;
    yield* sql`INSERT INTO orchestration_v2_projection_threads(thread_id,project_id,title,default_provider,runtime_mode,interaction_mode,created_at,updated_at,deleted_at,payload_json) VALUES ('gone-t','q','t','codex','approval-required','default','t','t','deleted','{}')`;
    yield* sql`INSERT INTO research_studies(study_id,project_id,thread_id,authority_id,owner_session_id,hypothesis,metric,metric_unit,metric_direction,baseline_command,experiment_command,allowed_targets_json,budget_unit,budget_ceiling,expires_at,policy,coordinator_mode,coordinator_status,report_id,status,locale,created_at,updated_at)
        VALUES ('s-gone','q','gone-t','auth','sess','배치 99','latency_ms','ms','lower_is_better','a','b','[]','cpu_ms',10,0,'fast-result','local','active',NULL,'completed','ko',0,0)`;
    yield* sql`INSERT INTO research_study_runs(run_id,study_id,project_id,authority_id,question_id,job_id,attempt_id,dispatch_id,operation_key,target_id,target_mode,policy,placement_reason,condition_label,command,status,execution,baseline_value,condition_value,unit,started_at,finished_at)
        VALUES ('run-gone','s-gone','q','auth','q-g','j','a','d','o','local','local','fast-result','p','batch 99','cmd','completed','completed',200,182,'ms',1766000000000,1766000001000)`;
    yield* sql`INSERT INTO research_experiment_log(entry_id,project_id,thread_id,run_id,verdict,title,created_at,updated_at)
        VALUES ('exp-gone','q','gone-t','run-gone','success','batch 99','t','t')`;
    yield* sql`PRAGMA foreign_keys = ON`;
    const hits = (yield* search({ query: "batch 99" })).hits;
    expect(hits).toHaveLength(0);
  }).pipe(Effect.provide(Sqlite.layerMemory)),
);

it.effect(
  "returns only the latest version of a report, even when an older one matches better",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const search = makeMemorySearch(sql, undefined);
      yield* sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at) VALUES ('q','q','/q','[]','t','t')`;
      yield* sql`INSERT INTO research_reports VALUES ('report','q','t')`;
      for (const [version, markdown] of [
        [1, "# T\n\ncache latency regression"],
        [2, "# T\n\ncache latency regression again"],
        [3, "# T\n\nlatency is fixed"],
      ] as const)
        yield* sql`INSERT INTO research_report_versions VALUES ('report',${version},'Report',${markdown},'digest',10,NULL,NULL,'2026-04-02')`;
      const ids = (query: string) =>
        search({ query }).pipe(Effect.map(({ hits }) => hits.map((hit) => hit.id)));
      expect(yield* ids("cache latency regression")).toEqual(["report@3"]);
      expect(yield* ids("regression")).toEqual([]);
    }).pipe(Effect.provide(Sqlite.layerMemory)),
);

it.effect("cuts a long hit to a short snippet around the match", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const search = makeMemorySearch(sql, undefined);
    yield* sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at) VALUES ('q','q','/q','[]','t','t')`;
    const note = "a ".repeat(700) + "Needle found" + " b".repeat(700);
    yield* sql`INSERT INTO research_evidence VALUES ('e','q',NULL,NULL,'{}',${note},'2026-04-03')`;
    const text = (yield* search({ query: "needle found" })).hits[0]?.text ?? "";
    expect(text.length).toBeLessThanOrEqual(800);
    expect(text).toMatch(/^….* a Needle found b .*…$/u);
  }).pipe(Effect.provide(Sqlite.layerMemory)),
);

it.effect("returns only the latest version of an archived report", () =>
  Effect.gen(function* () {
    const root = yield* Effect.acquireRelease(
      Effect.sync(() => NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "ntpo-archive-latest-"))),
      (path) => Effect.sync(() => NodeFS.rmSync(path, { recursive: true, force: true })),
    );
    const db = new NodeSqlite.DatabaseSync(NodePath.join(root, "review.sqlite"));
    db.exec(`
      CREATE TABLE rw_projects (project_id TEXT, name TEXT, is_sample INTEGER, deleting INTEGER, body TEXT);
      CREATE TABLE rw_report_versions (id TEXT, project_id TEXT, seq INTEGER, body TEXT);
      CREATE TABLE rw_search (project_id TEXT, version_id TEXT, target_id TEXT, body TEXT);
      INSERT INTO rw_projects VALUES ('p1', 'Latency Study', 0, 0, '{}');
      INSERT INTO rw_report_versions VALUES
        ('v2', 'p1', 2, '{"created":"2026-04-06","files":[{"kind":"markdown","name":"report.md"}]}'),
        ('v1', 'p1', 1, '{"created":"2026-04-05","files":[{"kind":"markdown","name":"report.md"}]}');
      INSERT INTO rw_search VALUES
        ('p1', 'v1', 'v1', 'Latency Study'), ('p1', 'v1', 'v1', '# R\n\nlatency regression'),
        ('p1', 'v2', 'v2', 'Latency Study'), ('p1', 'v2', 'v2', '# R\n\nlatency fixed');
    `);
    db.close();
    const search = makeMemorySearch(yield* SqlClient.SqlClient, root);
    const { hits } = yield* search({ query: "latency regression" });
    expect(hits.map((hit) => [hit.id, hit.text])).toEqual([["v2", "latency fixed"]]);
  }).pipe(Effect.provide(Sqlite.layerMemory)),
);

it("uses the desktop worker archive for stable, preview, custom and development roots", () => {
  expect(desktopArchiveRoot("/home/me/.ntpo/desktop", false)).toBe("/home/me/.ntpo/review");
  expect(desktopArchiveRoot("/home/me/.ntpo/desktop-nightly", false)).toBe("/home/me/.ntpo/review");
  expect(desktopArchiveRoot("/custom/desktop", false)).toBe("/custom/desktop/review");
  expect(desktopArchiveRoot("/custom", true)).toBe("/custom/review-dev");
});

it("reads archive summaries through a symlinked ancestor directory while rejecting a symlinked database file", () => {
  const base = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "ntpo-archive-mem-"));
  try {
    const realRoot = NodePath.join(base, "real-root");
    const linkedParent = NodePath.join(base, "linked-parent");
    const symlinkedFileRoot = NodePath.join(base, "symlinked-file-root");
    NodeFS.mkdirSync(realRoot);
    NodeFS.mkdirSync(symlinkedFileRoot);
    NodeFS.symlinkSync(realRoot, linkedParent);
    const dbPath = NodePath.join(realRoot, "review.sqlite");
    const db = new NodeSqlite.DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE rw_projects (project_id TEXT, name TEXT, is_sample INTEGER, deleting INTEGER, body TEXT);
      CREATE TABLE rw_report_versions (id TEXT, project_id TEXT, seq INTEGER, body TEXT);
      CREATE TABLE rw_search (project_id TEXT, version_id TEXT, target_id TEXT, body TEXT);
      INSERT INTO rw_projects VALUES ('p1', 'Latency Study', 0, 0, '{}');
      INSERT INTO rw_report_versions VALUES ('v1', 'p1', 1, '{"created":"2026-04-05","files":[{"kind":"markdown","name":"report.md"}]}');
      INSERT INTO rw_search VALUES ('p1', 'v1', 'v1', 'Latency Study');
      INSERT INTO rw_search VALUES ('p1', 'v1', 'v1', '# Report\n\nSummary text\n\n## Finding');
    `);
    db.close();
    NodeFS.symlinkSync(dbPath, NodePath.join(symlinkedFileRoot, "review.sqlite"));

    const viaAncestor: string[] = [];
    archiveSummaries(linkedParent, (hit) => viaAncestor.push(hit.text));
    expect(viaAncestor).toEqual(["Summary text · Finding"]);

    const viaSymlinkFile: string[] = [];
    archiveSummaries(symlinkedFileRoot, (hit) => viaSymlinkFile.push(hit.text));
    expect(viaSymlinkFile).toEqual([]);
  } finally {
    NodeFS.rmSync(base, { recursive: true, force: true });
  }
});
