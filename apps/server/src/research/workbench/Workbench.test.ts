import { archiveSummaries } from "./archiveMemory.ts";
// @effect-diagnostics nodeBuiltinImport:off - Real isolated SQLite and file fixtures.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";
import type { Access } from "./Workbench.ts";
import { watchFingerprint } from "../../../../../packages/research-workbench-core/src/watch.ts";
import { blob, sha } from "./importWorker.ts";
import { span } from "../../../../../packages/research-workbench-core/src/locators.ts";
import { sampleStudy } from "../../../../../packages/research-workbench-core/src/sampleStudy.ts";
import { designFields } from "../../../../../packages/research-workbench-core/src/handoff.ts";
import type { Preview } from "../../../../../packages/research-workbench-core/src/model.ts";

import { setup } from "./Workbench.testkit.ts";

it("T03 T04 T07 imports once, checks changed origins and detects corrupt evidence", async () => {
  using ctx = setup();
  const { w, tmp, call } = ctx;
  const file = NodePath.join(tmp, "한글 문서.md");
  NodeFS.writeFileSync(file, "안녕하세요");
  const project = "prj-test";
  await expect(
    call("imports.preview", {}, { paths: [NodePath.join(tmp, "사라진 보고서.md")] }, project),
  ).rejects.toThrow("READ_FAILED");
  const preview = (await call("imports.preview", {}, { paths: [file] }, project)) as Preview;
  const input = { name: "test", handle: preview.id };
  NodeFS.writeFileSync(file, "changed");
  await expect(call("imports.commit", input, {}, project)).rejects.toThrow("SOURCE_CHANGED");
  expect(w.home()).toHaveLength(0);
  NodeFS.writeFileSync(file, "안녕하세요");
  const version = await call("imports.commit", input, {}, project, 0, "request");
  NodeFS.unlinkSync(file);
  expect(await call("imports.commit", input, {}, project, 0, "request")).toEqual(version);
  await expect(
    call("imports.commit", { ...input, name: "x" }, {}, project, 0, "request"),
  ).rejects.toThrow("IDEMPOTENCY_CONFLICT");
  expect(await call("document", { version, file: "한글 문서.md" }, {}, project)).toMatchObject({
    text: "안녕하세요",
  });
  NodeFS.writeFileSync(blob(w.root, preview.files[0]!.sha), "broken");
  await expect(call("document", { version, file: "한글 문서.md" }, {}, project)).rejects.toThrow(
    "EVIDENCE_CORRUPTED",
  );
});
it("T08 T12–T19 keeps decisions and checkpoints, requires a question, verifies redaction and links results", async () => {
  using ctx = setup();
  const { w, seed, call, load, tmp } = ctx;
  expect(await call("sync.profile", { savedOnly: true })).toBeNull();
  await call("sync.profile", { save: true, name: "Kim", url: "" });
  expect(await call("sync.profile", { savedOnly: true })).toMatchObject({ name: "Kim" });
  expect(await call("storage.stats")).toMatchObject({ consent: false });
  await expect(call("storage.pilot", { enabled: true, task: "/home/test" })).rejects.toThrow(
    "INVALID_TASK",
  );
  await call("storage.pilot", { enabled: true, task: "pilot-secret" });
  const version = await seed();
  const text = sampleStudy().text;
  const start = text.indexOf("R2");
  const saved = NodePath.join(ctx.tmp, "brief.md");
  await call("report.export", { text: "report" }, { destination: saved });
  expect(NodeFS.readFileSync(saved, "utf8")).toBe("report");
  await expect(
    call("report.export", { text: "changed" }, { destination: saved }),
  ).rejects.toThrow();
  expect(NodeFS.readFileSync(saved, "utf8")).toBe("report");
  expect(await call("report.view", { version })).toBeNull();
  const views = NodePath.join(w.root, "views");
  NodeFS.mkdirSync(views);
  const layout = NodePath.join(views, load().versions[0]?.hash + ".json");
  NodeFS.writeFileSync(layout, "{}");
  expect(await call("report.view", { version })).toBe("{}");
  NodeFS.writeFileSync(layout, " ".repeat(16385));
  expect(await call("report.view", { version })).toBeNull();
  expect(await call("reports.preview")).toMatchObject({
    figure: {
      name: "time",
      unit: "ms",
      points: expect.arrayContaining([expect.objectContaining({ value: 9 })]),
    },
  });
  const brief = await call("table.brief", { version, file: "timings.csv" });
  expect(brief).toMatchObject({
    rows: 4,
    unit: "ms",
    metrics: [{ name: "time", low: { value: 9 }, high: { value: 22 } }],
  });
  const claim = await call("claims.create", {
    version,
    kind: "comparison",
    text: "전체 시간 단축",
    source: { file: "report.md", locator: span(text, start, text.indexOf(".", start) + 1) },
  });
  const base = { version, claim };
  const metric = (record: number) => ({
    file: "timings.csv",
    record,
    column: 2,
    unit: "ms",
    direction: "lower",
    conditions: {},
  });
  await call("comparisons.check", {
    ...base,
    question: "latency",
    base: metric(2),
    candidates: [metric(3)],
    vary: ["model"],
  });
  expect(load().comparisons[0]?.results[0]?.math).toBeNull();
  await call("claims.link", {
    ...base,
    role: "support",
    source: { file: "timings.csv", locator: { kind: "csv_cell", record: 5, column: 2 } },
  });
  await expect(
    call("claims.decide", { ...base, status: "supported", scope: "all" }),
  ).rejects.toThrow("INCOMPARABLE_PAIR");
  await expect(call("claims.decide", { ...base, status: "needs_evidence" })).rejects.toThrow(
    "QUESTION_REQUIRED",
  );
  const old = load().project.revision;
  const question = await call("questions.create", {
    ...base,
    body: "측정 범위는? /home/someone/lab",
  });
  await expect(
    call("claims.decide", { ...base, status: "needs_evidence" }, {}, ctx.projectId, old),
  ).rejects.toThrow("REVISION_CONFLICT");
  const decision = await call("claims.decide", { ...base, status: "needs_evidence" });
  await call("checkpoints.save", { version, name: "제출" });
  await call("claims.decide", { ...base, status: "rejected", reason: "범위가 다름" });
  expect(load().decisions[1]?.prev).toEqual(decision);
  expect(() => w.db.exec("DELETE FROM rw_review_decisions")).toThrow("IMMUTABLE");
  const csv = load().versions[0]!.files.find((f) => f.kind === "csv")!;
  await call("projects.saveResume", { ...base, file: "report.md", hidden: { [csv.sha]: [1, 8] } });
  expect(await call("reports.preview")).not.toHaveProperty("figure");
  const draft = (await call("handoffs.preview", { question })) as { hash: string; body: string };
  expect(draft.body).not.toContain("someone");
  expect(draft.body).not.toContain("12.0");
  expect(draft.body).not.toContain("사전 계산");
  expect(w.home()[0]?.orbit.waitingForTeam).toBe(false);
  let textCopied = "";
  const access = {
    copy: (t: string) => {
      textCopied = t;
    },
  };
  await expect(call("handoffs.copy", { question, hash: draft.hash }, access)).rejects.toThrow(
    "SENSITIVE_CONTENT_UNCONFIRMED",
  );
  await call("handoffs.copy", { question, hash: draft.hash, confirmed: true }, access);
  expect(textCopied).toBe(draft.body);
  expect(w.home()[0]?.orbit.waitingForTeam).toBe(true);
  await call("questions.reply", {
    ...base,
    question,
    kind: "counter",
    body: "확인 필요",
    author: "동료",
  });
  expect(w.home()[0]?.orbit.waitingForTeam).toBe(false);
  const plan = await call("plans.save", {
    ...base,
    question,
    design: Object.fromEntries(Object.keys(designFields).map((k) => [k, "test"])),
    status: "ready",
  });
  const destination = NodePath.join(tmp, "next-plan.json");
  await call("plans.export", { plan, confirmed: true }, { destination });
  expect(JSON.parse(NodeFS.readFileSync(destination, "utf8")).executionAuthorized).toBe(false);
  const v2 = await seed(true);
  await call("plans.linkResult", { plan, version: v2, requestId: plan });
  expect(load().results[0]?.differences).toContain("누락 · test");
  expect(load().versions.at(-1)?.changed).toContain(claim);
  expect(load().checkpoints[0]?.decisions).toEqual([decision]);
  expect(load().replies[0]?.version).toBe(version);
  await call("evidence.resolve", { id: load().evidence[0]?.id });
  await call("storage.pilot", { enabled: false });
  const file = NodePath.join(w.root, "pilot.jsonl"),
    out = NodePath.join(tmp, "anonymous.json");
  const log = NodeFS.readFileSync(file, "utf8");
  await call("evidence.resolve", { id: load().evidence[0]?.id });
  expect(NodeFS.readFileSync(file, "utf8")).toBe(log);
  expect(log).not.toMatch(/pilot-secret|someone|report\.md|측정 범위|기각|\/home/u);
  NodeFS.appendFileSync(
    file,
    JSON.stringify({ ...JSON.parse(log.split("\n")[0]!), injected: "private path" }) + "\n",
  );
  await call("pilot.export", {}, { destination: out });
  const content = NodeFS.readFileSync(out, "utf8");
  expect(content).not.toContain("private path");
  const rows = JSON.parse(content) as { event: string }[];
  expect([...new Set(rows.map((r) => r.event))].sort()).toEqual([
    "decision_saved",
    "evidence_opened",
    "handoff_copied",
    "import_confirmed",
    "plan_exported",
    "result_linked",
  ]);
  for (const row of rows)
    expect(Object.keys(row).sort()).toEqual(["code", "event", "ms", "task", "utc"]);
});
it("T20–T22 isolates projects, restores a verified snapshot and rejects corrupted backups", async () => {
  using ctx = setup();
  const { seed, call, w, tmp, load } = ctx;
  const version = await seed();
  await expect(call("document", { version, file: "report.md" }, {}, "prj-other")).rejects.toThrow(
    "CROSS_PROJECT_REF",
  );
  const backup = (await call("storage.backup", {}, { destination: tmp })) as string;
  await call("projects.delete", { name: load().project.name });
  expect(w.home()).toHaveLength(0);
  await call("storage.restore", {}, { destination: backup });
  expect(load().versions[0]?.id).toEqual(version);
  NodeFS.writeFileSync(blob(backup, load().versions[0]!.files[0]!.sha), "broken");
  await expect(call("storage.restore", {}, { destination: backup })).rejects.toThrow(
    "EVIDENCE_CORRUPTED",
  );
  expect(load().versions[0]?.id).toEqual(version);
  expect(String(await call("diagnostics.export"))).not.toContain("속도");
});

it("T02 T14 preserves a review on row moves and flags changed controls, even with the same metric", async () => {
  using ctx = setup();
  const { w, call, tmp } = ctx;
  const project = "prj-rows";
  const file = NodePath.join(tmp, "cells.csv");
  const text = "이 주장";
  const save = async (rows: string) => {
    NodeFS.writeFileSync(file, "id,time,batch\n" + rows);
    const preview = (await call(
      "imports.preview",
      { text },
      { paths: [file] },
      project,
    )) as Preview;
    return await call("imports.commit", { name: "버전", handle: preview.id }, {}, project);
  };
  const version = await save("a,1,2\nb,1,3");
  const hits = await call("search", { query: "batch" }, {}, project);
  expect(hits).toMatchObject([{ target_id: "csv:cells.csv", snippet: "표에서 검색어 발견" }]);
  const claim = await call(
    "claims.create",
    {
      version,
      kind: "observation",
      text,
      source: { file: "report.md", locator: span(text, 0, text.length) },
    },
    {},
    project,
  );
  await call(
    "claims.link",
    {
      version,
      claim,
      role: "support",
      source: { file: "cells.csv", locator: { kind: "csv_cell", record: 2, column: 2 } },
    },
    {},
    project,
  );
  await save("b,1,3\na,1,2");
  expect(w.load(project).versions.at(-1)?.changed).toEqual([]);
  const next = w.load(project).versions.at(-1)!.id;
  const copied = await call(
    "claims.create",
    {
      version: next,
      kind: "observation",
      text,
      source: { file: "report.md", locator: span(text, 0, text.length) },
    },
    {},
    project,
  );
  await call(
    "claims.link",
    {
      version: next,
      claim: copied,
      role: "support",
      source: { file: "cells.csv", locator: { kind: "csv_cell", record: 3, column: 2 } },
    },
    {},
    project,
  );
  await save("b,1,3\na,1,4");
  expect(w.load(project).versions.at(-1)?.changed).toContain(copied);
  expect(w.home()[0]?.reasons).toContain("근거 변경");
  const reviewed = w.load(project).versions.at(-1)?.id;
  await call("projects.ackDiff", { version: reviewed }, {}, project);
  expect(w.home()[0]?.reasons).not.toContain("근거 변경");
  expect(w.load(project).versions.at(-1)?.changed).toContain(copied);
  expect(await call("search", { query: "주장" }, {}, project)).toHaveLength(1);
  expect(
    ((await call("search", { query: "주장", history: true }, {}, project)) as unknown[]).length,
  ).toBeGreaterThan(0);
});
it("T03 T04 validates file limits and preserves CP949 and byte order marks", async () => {
  using ctx = setup();
  const { call, tmp } = ctx;
  const file = NodePath.join(tmp, "한글.md");
  NodeFS.writeFileSync(file, Buffer.from("c7d1b1db", "hex"));
  await expect(call("imports.preview", {}, { paths: [file] })).rejects.toThrow("INVALID_ENCODING");
  const preview = (await call(
    "imports.preview",
    { encoding: "cp949" },
    { paths: [file] },
    "prj-encoding",
  )) as Preview;
  const version = await call(
    "imports.commit",
    { name: "한글", handle: preview.id },
    {},
    "prj-encoding",
  );
  expect(await call("document", { version, file: "한글.md" }, {}, "prj-encoding")).toMatchObject({
    text: "한글",
  });
  NodeFS.writeFileSync(file, "\uFEFF테스트");
  expect(
    ((await call("imports.preview", { encoding: "cp949" }, { paths: [file] })) as Preview).files[0]
      ?.encoding,
  ).toBe("utf-8");
  NodeFS.truncateSync(file, 5242881);
  await expect(call("imports.preview", {}, { paths: [file] })).rejects.toThrow("BODY_LIMIT");
});

it("T15 freezes the latest decision once and keeps subsequent answers on their own version", async () => {
  using ctx = setup();
  const { call, seed, load } = ctx;
  const version = await seed();
  const claim = await call("claims.create", {
    version,
    kind: "observation",
    text: "가설",
    source: { file: "report.md", locator: span(sampleStudy().text, 2, 4) },
  });
  const base = { version, claim };
  await call("claims.decide", { ...base, status: "rejected", reason: "초기" });
  const last = await call("claims.decide", { ...base, status: "rejected", reason: "제출 시점" });
  const checkpoint = await call("checkpoints.save", { version, name: "제출" });
  const question = await call("questions.create", { ...base, checkpoint, body: "리뷰 의견" });
  const v2 = await seed(true);
  await expect(call("checkpoints.answer", { question, version, body: "구버전" })).rejects.toThrow(
    "SOURCE_CHANGED",
  );
  await call("checkpoints.answer", { question, version: v2, body: "수정된 조건 설명" });
  expect(load().checkpoints[0]?.decisions).toEqual([last]);
  expect(load().replies[0]).toMatchObject({ version: v2, question, kind: "response" });
  expect(load().questions[0]?.version).toBe(version);
  await call("projects.delete", { name: load().project.name });
  expect(ctx.w.home()).toEqual([]);
});
it("binds offline replies to exported content and a single unresolved question", async () => {
  using ctx = setup();
  const { tmp, w, seed, call, load } = ctx;
  const version = await seed();
  const claim = await call("claims.create", {
    version,
    kind: "comparison",
    text: "<script>alert(1)</script> token=ABCXYZ",
    source: { file: "report.md", locator: span(sampleStudy().text, 2, 4) },
  });
  const question = await call("questions.create", {
    version,
    claim,
    body: "/home/someone/private",
  });
  const args = { question, refs: [] };
  const { hash } = (await call("packets.preview", args)) as { hash: string };
  const destination = NodePath.join(tmp, "review.html");
  await expect(call("packets.export", { ...args, hash }, { destination })).rejects.toThrow(
    "SENSITIVE_CONTENT_UNCONFIRMED",
  );
  const packetId = await call(
    "packets.export",
    { ...args, hash, confirmed: true },
    { destination },
  );
  const html = NodeFS.readFileSync(destination, "utf8");
  expect(html).not.toMatch(/someone|ABCXYZ|<script>alert/);
  expect(html).toContain("가림");
  expect(html).toContain("Prepared with NTPO");
  expect(html).toContain("@media print");
  expect(html).toContain("connect-src 'none'");
  const data = {
    schemaVersion: 1,
    packetId,
    hash,
    claimId: claim,
    projectId: ctx.projectId,
    versionId: version,
    versionHash: load().versions[0]?.hash,
    questionId: question,
    author: "동료",
    body: "의견",
    kind: "counter",
  };
  for (const patch of [
    { projectId: "other" },
    { versionId: "unknown" },
    { questionId: "other" },
    { hash: "bad" },
    { kind: "response" },
    { body: "x".repeat(66000) },
  ])
    await expect(
      call("packets.resolve", { text: JSON.stringify({ ...data, ...patch }) }),
    ).rejects.toThrow();
  const text = "\x60\x60\x60json\n" + JSON.stringify(data) + "\n\x60\x60\x60";
  expect(await call("packets.resolve", { text })).toMatchObject({ projectId: ctx.projectId });
  await call("packets.import", { text });
  await expect(call("packets.import", { text: JSON.stringify(data) })).rejects.toThrow(
    "DUPLICATE_REPLY",
  );
  expect(w.home()[0]?.orbit.intervention?.kind).toBe("counter_reply");
  expect(load().decisions).toHaveLength(0);
  await call("questions.resolve", { question, reason: "확인" });
  await expect(
    call("packets.import", { text: JSON.stringify({ ...data, body: "new" }) }),
  ).rejects.toThrow("INVALID_PACKET");
});
it("masks a scalar selected via a sensitive JSON pointer before the packet preview", async () => {
  using ctx = setup();
  const { tmp, call } = ctx;
  const md = NodePath.join(tmp, "paper.md"),
    json = NodePath.join(tmp, "data.json");
  NodeFS.writeFileSync(md, "보고서");
  NodeFS.writeFileSync(json, JSON.stringify({ token: "example value" }));
  const p = "prj-test";
  const send = (m: string, i: Record<string, unknown>) => call(m, i, {}, p);
  const preview = (await call("imports.preview", {}, { paths: [md, json] }, p)) as Preview;
  const version = await send("imports.commit", { name: "검토", handle: preview.id });
  const claim = await send("claims.create", {
    version,
    text: "결과",
    kind: "comparison",
    source: { file: "paper.md", locator: span("보고서", 0, 3) },
  });
  const ref = await send("claims.link", {
    version,
    claim,
    role: "reference",
    source: { file: "data.json", locator: { kind: "json_pointer", path: "/token" } },
  });
  const question = await send("questions.create", { version, claim, body: "확인" });
  expect(JSON.stringify(await send("packets.preview", { question, refs: [ref] }))).not.toContain(
    "example value",
  );
  expect(JSON.stringify(await send("handoffs.preview", { question }))).not.toContain(
    "example value",
  );
});

it("merges two local decisions by source without replacing a judgment or duplicating a peer", async () => {
  using a = setup();
  using b = setup();
  for (const ctx of [a, b]) {
    const version = await ctx.seed();
    const claim = await ctx.call("claims.create", {
      version,
      kind: "observation",
      text: "공통 주장",
      source: { file: "report.md", locator: span(sampleStudy().text, 2, 4) },
    });
    if (ctx === a)
      await ctx.call("claims.link", {
        version,
        claim,
        source: { file: "report.md", locator: span(sampleStudy().text, 2, 4) },
        role: "support",
      });
    await ctx.call("claims.decide", {
      version,
      claim,
      scope: "공통 조건",
      status: ctx === a ? "supported" : "rejected",
      reason: "검토 의견",
    });
    await ctx.call("sync.profile", { save: true, name: ctx === a ? "A" : "B", url: "" });
    expect(await ctx.call("sync.export", {}, { destination: a.tmp })).toBe(ctx === a ? 3 : 2);
    await ctx.call("sync.profile", { save: true, name: "Renamed", url: "" });
    expect(await ctx.call("sync.export", {}, { destination: a.tmp })).toBe(0);
  }
  expect(await a.call("sync.import", {}, { destination: a.tmp })).toBe(2);
  expect(await a.call("sync.import", {}, { destination: a.tmp })).toBe(0);
  expect(a.load().decisions).toHaveLength(1);
  expect(a.load().peers?.filter((p) => p.kind === "rejected")).toHaveLength(1);
  expect(a.w.home()[0]?.orbit.intervention?.kind).toEqual("counter_reply");
  const peer = a.load().peers?.find((p) => p.kind === "rejected");
  await a.call("sync.resolve", { id: peer?.id, version: peer?.version, claim: peer?.claim });
  expect(a.w.home()[0]?.orbit.intervention).toBeNull();
  using copy = setup();
  const backup = (await a.call("storage.backup", {}, { destination: a.tmp })) as string;
  await copy.call("storage.restore", {}, { destination: backup });
  expect(await copy.call("sync.export", {}, { destination: copy.tmp })).toBe(0);
  const dir = NodePath.join(a.tmp, ".ntpo/review/events");
  NodeFS.appendFileSync(NodePath.join(dir, NodeFS.readdirSync(dir)[0]!), "{}\n");
  await expect(b.call("sync.import", {}, { destination: a.tmp })).rejects.toThrow("INVALID_LEDGER");
  expect(b.load().peers).toHaveLength(0);
});

it("hands off study files atomically, versioning one review per execution scope", async () => {
  using ctx = setup();
  const { call, w } = ctx;
  const link = { linkedProjectId: "alpha", linkedEnvironmentId: "host", linkedStudyId: "trial" };
  const project = "prj-review";
  const send = async (text: string, id = project, revision = 0) => {
    const preview = (await call(
      "imports.preview",
      {
        text,
        csv: "value\n2",
        manifest: JSON.stringify({
          schemaVersion: 1,
          requestId: "trial",
          report: "report.md",
          artifacts: ["measurements.csv"],
          metrics: [{ source: { file: "measurements.csv", record: 2, column: 1 }, value: 2 }],
        }),
      },
      {},
      id,
    )) as Preview;
    return call(
      "imports.commit",
      { ...link, name: "Measurements", handle: preview.id },
      {},
      id,
      revision,
    );
  };
  const first = await send("# Report");
  expect(w.project(project)).toMatchObject(link);
  expect(w.load(project).versions[0]?.files.map((f) => f.name)).toEqual([
    "report.md",
    "measurements.csv",
    "manifest.json",
  ]);
  await expect(send("# Conflict")).rejects.toThrow("REVISION_CONFLICT");
  await expect(send("# Other", "prj-other")).rejects.toThrow("CROSS_PROJECT_REF");
  expect(w.project("prj-other")).toBeNull();
  await call("projects.link", link, {}, project);
  await expect(
    call("projects.link", { ...link, linkedProjectId: "beta" }, {}, project),
  ).rejects.toThrow("CROSS_PROJECT_REF");
  await send("# Report v2", project, 2);
  expect(w.load(project).versions.at(-1)?.parent).toBe(first);
  expect(w.home()[0]?.project.linkedProjectId).toBe("alpha");
  for (const report of ["r1", "r2"]) {
    const id = "prj-" + report;
    const preview = (await call(
      "imports.preview",
      { text: "# General report" },
      {},
      id,
    )) as Preview;
    await call(
      "imports.commit",
      {
        handle: preview.id,
        name: report,
        linkedProjectId: "alpha",
        linkedEnvironmentId: "host",
        linkedReportId: report,
      },
      {},
      id,
    );
    expect(w.project(id)?.linkedReportId).toBe(report);
  }
  const wrong = (await call(
    "imports.preview",
    {
      text: "modified",
      manifest: JSON.stringify({
        schemaVersion: 1,
        requestId: "trial",
        report: { file: "report.md", sha256: "other" },
      }),
    },
    {},
    project,
  )) as Preview;
  await expect(
    call("imports.commit", { name: "changed", handle: wrong.id }, {}, project),
  ).rejects.toThrow("SOURCE_CHANGED");
  for (const file of wrong.files) expect(NodeFS.existsSync(blob(w.root, file.sha))).toBe(false);
  for (const file of w.load(project).versions[0]!.files)
    expect(NodeFS.existsSync(blob(w.root, file.sha))).toBe(true);
  expect(w.load(project).versions).toHaveLength(2);
  await expect(
    call("imports.preview", { text: "x", manifest: "not json" }, {}, project),
  ).rejects.toThrow();
});

it("persists only trusted watch settings and preserves decisions across a watched import", async () => {
  using ctx = setup();
  const { w, tmp, call } = ctx;
  const id = "prj-watched";
  const file = NodePath.join(tmp, "report.md");
  const localWatch = { dir: tmp, depth: 0, pattern: "*" } as const;
  const request = (method: string, input: Record<string, unknown> = {}, access: Access = {}) =>
    call(method, input, access, id);
  const text = "First result.";
  const first = (await request("imports.preview", { text })) as Preview;
  const version = await request("imports.commit", { name: "Results", handle: first.id });
  const claim = await request("claims.create", {
    version,
    kind: "comparison",
    text,
    source: { file: "report.md", locator: span(text, 0, text.length) },
  });
  await request("claims.decide", { version, claim, status: "rejected", reason: "different scope" });
  const before = w.load(id);
  await expect(request("watch.save", { localWatch })).rejects.toThrow("INVALID_PATH");
  await expect(
    request("watch.save", {}, { localWatch: { ...localWatch, pattern: "../*" } }),
  ).rejects.toThrow("INVALID_PATH");
  await request("watch.save", {}, { localWatch });
  expect(w.home()[0]?.localWatch).toEqual(localWatch);
  expect(w.project(id)?.revision).toBe(before.project.revision + 1);
  await request(
    "watch.save",
    {},
    { localWatch: { ...localWatch, paused: true, dismissedFingerprint: "old" } },
  );
  expect(await request("watch.list")).toMatchObject([
    { localWatch: { paused: true, dismissedFingerprint: "old" } },
  ]);
  await request(
    "watch.save",
    {},
    { localWatch: { ...localWatch, paused: false, dismissedFingerprint: "old" } },
  );
  NodeFS.writeFileSync(file, "New result.");
  const { size, mtimeMs } = NodeFS.statSync(file);
  const access = {
    paths: [file],
    localWatch: {
      ...localWatch,
      dismissedFingerprint: sha(watchFingerprint([{ name: "report.md", size, mtimeMs }])),
    },
  };
  const preview = (await request("imports.preview", {}, access)) as Preview;
  expect(preview.localWatch).toEqual(access.localWatch);
  expect(w.project(id)?.localWatch?.dismissedFingerprint).toBe("old");
  await request("imports.commit", { handle: preview.id });
  expect(w.project(id)?.localWatch).toEqual(access.localWatch);
  expect(w.load(id).decisions).toEqual(before.decisions);
  expect(w.load(id).versions.map((v) => v.seq)).toEqual([1, 2]);
  const duplicate = (await request("imports.preview", {}, access)) as Preview;
  expect(duplicate.duplicate).toBeTruthy();
  await expect(request("imports.commit", { handle: duplicate.id })).rejects.toThrow(
    "DUPLICATE_VERSION",
  );
  const backup = (await request("storage.backup", {}, { destination: tmp })) as string;
  await request("watch.unbind");
  expect(w.project(id)?.localWatch).toBeUndefined();
  expect(w.load(id).versions).toHaveLength(2);
  expect(NodeFS.readFileSync(file, "utf8")).toBe("New result.");
  await request("storage.restore", {}, { destination: backup });
  expect(w.project(id)?.localWatch).toBeUndefined();
  expect(w.load(id).versions).toHaveLength(2);
});

it("saves a reviewed proposal as a new question and editable draft without execution authority", async () => {
  using ctx = setup();
  const version = await ctx.seed();
  const text = sampleStudy().text;
  const claim = await ctx.call("claims.create", {
    version,
    kind: "comparison",
    text: "범위",
    source: { file: "report.md", locator: span(text, 0, 5) },
  });
  await ctx.call("plans.save", {
    version,
    claim,
    status: "draft",
    newQuestion: "동일 범위?",
    design: { fixed: "깊이 포함" },
  });
  const state = ctx.load();
  expect(state.plans[0]).toMatchObject({
    status: "draft",
    executionAuthorized: false,
    question: state.questions[0]?.id,
  });
  expect(state.decisions).toHaveLength(0);
});

it("previews chat snapshots without writing and creates a read-only request from a linked ready plan", async () => {
  using ctx = setup();
  const project = "prj-chat";
  const request = (m: string, i: Record<string, unknown>) => ctx.call(m, i, {}, project);
  const file = (name: string, value: string) => ({
    name,
    data: new TextEncoder().encode(value).buffer,
  });
  const text = "Estimated effect reversed.";
  const chatFiles = [file("notes.md", text), file("a.csv", "a,b\n1,2"), file("data.json", "{}")];
  await expect(
    request("imports.preview", { chatFiles: [file("../notes.md", text)] }),
  ).rejects.toThrow("INVALID_PATH");
  const preview = (await request("imports.preview", { chatFiles })) as Preview;
  expect(preview.files.map((f) => f.name)).toEqual(["notes.md", "a.csv", "data.json"]);
  expect(ctx.w.home()).toHaveLength(0);
  const version = await request("imports.commit", {
    handle: preview.id,
    name: "chat",
    linkedProjectId: "project",
    linkedEnvironmentId: "env",
    linkedReportId: "chat-abcd",
  });
  const claim = await request("claims.create", {
    version,
    kind: "comparison",
    text: "effect",
    source: { file: "notes.md", locator: span(text, 0, 5) },
  });
  const base = { version, claim };
  const question = await request("questions.create", { ...base, body: "Why?" });
  const design = Object.fromEntries(Object.keys(designFields).map((k) => [k, "example"]));
  const direct = await request("plans.save", {
    ...base,
    newQuestion: "Repeat?",
    design,
    status: "ready",
  });
  expect(await request("plans.draft", { plan: direct })).toMatchObject({
    question: "Repeat?",
    executionAuthorized: false,
  });
  const revised = await request("plans.save", {
    ...base,
    question,
    design: { ...design, question: "Changed goal" },
    status: "ready",
  });
  expect(await request("plans.draft", { plan: revised })).toMatchObject({
    question: "Changed goal",
    executionAuthorized: false,
  });
  expect(ctx.w.load(project).questions.find((q) => q.id === question)?.body).toBe("Why?");
  const plan = await request("plans.save", { ...base, question, design, status: "ready" });
  const before = ctx.w.load(project);
  expect(await request("plans.draft", { plan })).toMatchObject({
    executionAuthorized: false,
    question: "Why?",
    requestId: plan,
    ...design,
  });
  expect(ctx.w.load(project)).toEqual(before);
  await request("questions.reply", {
    ...base,
    question,
    kind: "counter",
    body: "sample?",
    author: "peer",
  });
  await expect(request("plans.draft", { plan })).rejects.toThrow("SOURCE_CHANGED");
  expect(await request("plans.draft", { plan, confirmed: true })).toMatchObject({
    executionAuthorized: false,
  });
});

it("opens both regression estimates and rechecks aligned data without ML controls", async () => {
  using ctx = setup();
  const id = "sample-stats-test";
  for (const v2 of [false, true]) {
    const preview = (await ctx.call("imports.preview", { sample: true, v2 }, {}, id)) as Preview;
    await ctx.call("imports.commit", { handle: preview.id, name: preview.title }, {}, id);
    const state = ctx.w.load(id);
    const pair = state.comparisons.at(-1)!;
    expect(pair.question).toBe("general");
    expect(pair.results[0]?.status).toBe(v2 ? "comparable" : "incompatible");
    expect(pair.results[0]?.checks.map((c) => c.key)).not.toContain("batch");
    expect(pair.results[0]?.checks.filter((c) => c.state === "mismatch").map((c) => c.key)).toEqual(
      v2 ? [] : ["dataset", "scope"],
    );
    expect(pair.metrics?.map((m) => m.value)).toEqual([2.4, v2 ? 2.1 : -1.1]);
    expect(state.evidence.filter((e) => e.claim === pair.claim)).toHaveLength(2);
    expect(state.decisions).toHaveLength(0);
  }
});

it("saves a hold and its first question in one revision and rejects blank questions", async () => {
  using ctx = setup();
  const { seed, load, call, projectId } = ctx;
  const version = await seed();
  const claim = await call("claims.create", {
    version,
    kind: "observation",
    text: "Trial",
    source: { file: "report.md", locator: span(sampleStudy().text, 2, 4) },
  });
  const revision = load().project.revision;
  const hold = { version, claim, status: "needs_evidence", newQuestion: "Does it replicate?" };
  await expect(call("claims.decide", { ...hold, newQuestion: "   " })).rejects.toThrow();
  expect(load().questions).toHaveLength(0);
  expect(load().decisions).toHaveLength(0);
  const save = () => call("claims.decide", hold, {}, projectId, revision, "hold-once");
  const id = await save();
  expect(await save()).toEqual(id);
  const state = load();
  expect(state.project.revision).toBe(revision + 1);
  expect(state.questions).toMatchObject([
    { claim, version, body: hold.newQuestion, resolution: "" },
  ]);
  expect(state.decisions).toMatchObject([{ claim, version, id, status: hold.status }]);
});

it("searches the latest version of every report and counts its files", async () => {
  using ctx = setup();
  const { w, tmp, call } = ctx;
  const importReport = async (project: string, body: string) => {
    const file = NodePath.join(tmp, project + ".md");
    NodeFS.writeFileSync(file, body);
    const preview = (await call("imports.preview", {}, { paths: [file] }, project)) as Preview;
    return call("imports.commit", { name: project, handle: preview.id }, {}, project);
  };
  await importReport("prj-depth", "# depth 병합\n\n깊이 구간을 나눠 병합했다.");
  await importReport("prj-speed", "# 속도\n\n처리 시간을 쟀다.");
  await importReport("prj-speed", "# 속도\n\n재측정 결과만 남겼다.");
  const found = async (query: string) =>
    ((await call("reports.search", { query }, {}, "home")) as { projectId: string }[]).map(
      (hit) => hit.projectId,
    );
  expect(new Set(await found("병합"))).toEqual(new Set(["prj-depth"]));
  expect(await found("재측정")).toContain("prj-speed");
  expect(await found("처리")).toEqual([]);
  expect(w.home().map((row) => row.files)).toEqual([1, 1]);
});

it("previews the latest version's first paragraph, section headings and files", async () => {
  using ctx = setup();
  const { tmp, call } = ctx;
  const importReport = async (body: string) => {
    const file = NodePath.join(tmp, "report.md");
    NodeFS.writeFileSync(file, body);
    const preview = (await call("imports.preview", {}, { paths: [file] }, "prj-r")) as Preview;
    return call("imports.commit", { name: "prj-r", handle: preview.id }, {}, "prj-r");
  };
  await importReport("# 속도\n\n처음 측정했다.");
  await importReport(
    "---\ntitle: x\n---\n# 속도\n\n**R2**가 [R1](a.md)보다\n빠르다.\n\n둘째 문단.\n\n## 측정 방법\n\n```\n## 코드 안 제목\n```\n\n### 결과 #\n",
  );
  expect(await call("reports.preview", {}, {}, "prj-r")).toEqual({
    summary: "R2가 R1보다 빠르다.",
    headings: ["측정 방법", "결과"],
    files: ["report.md"],
  });
});

it("reads imported report outlines and shows only explicit decision reuse in other current reports", async () => {
  using ctx = setup();
  const { tmp, call, w } = ctx;
  const put = async (id: string, body: string) => {
    const file = NodePath.join(tmp, "report.md");
    NodeFS.writeFileSync(file, body);
    const preview = (await call("imports.preview", {}, { paths: [file] }, id)) as Preview;
    await call("imports.commit", { name: id, handle: preview.id }, {}, id);
  };
  await put("prj-a", "# A\n\nLatency check\n\n## Speed\n[decision:d-1]");
  await put("prj-b", "# B\n\nSame method [decision:d-1]");
  await put("prj-c", "# C\n\nLatency check [decision:d-10]");
  const hits: string[] = [];
  archiveSummaries(w.root, (hit) => hits.push(hit.text));
  expect(hits).toContain("Latency check · Speed");
  expect(await call("reports.preview", {}, {}, "prj-a")).toMatchObject({
    relatedProjects: ["prj-b"],
  });
  await put("prj-b", "# Updated\n\nUnrelated");
  expect(await call("reports.preview", {}, {}, "prj-a")).not.toHaveProperty("relatedProjects");
});

it("anchors personal questions and notes to immutable text without making claims or decisions", async () => {
  using ctx = setup();
  const { seed, call, load } = ctx;
  const version = await seed();
  const text = sampleStudy().text;
  const start = text.indexOf("R2");
  const quote = text.slice(start, text.indexOf(".", start) + 1);
  const source = { file: "report.md", locator: span(text, start, start + quote.length) };
  const input = { version, source, quote, body: "실행 환경은?", kind: "question" };
  const before = load();
  const id = await call("passages.save", input);
  await call("projects.saveResume", { version, file: "report.md", scroll: 47 });
  expect(load().passages).toMatchObject([{ ...input, id }]);
  expect(load().claims).toEqual(before.claims);
  expect(load().decisions).toEqual(before.decisions);
  expect(load().questions).toEqual(before.questions);
  await expect(call("passages.save", { ...input, quote: "other" })).rejects.toThrow(
    "SOURCE_CHANGED",
  );
  await expect(
    call("passages.save", { ...input, source: { ...source, file: "wrong.md" } }),
  ).rejects.toThrow();
  await expect(call("passages.save", { ...input, kind: "wrong" })).rejects.toThrow();
  await expect(call("passages.save", { ...input, body: " " })).rejects.toThrow();
  await call("passages.save", { ...input, id, body: "다시 측정" });
  const newer = await seed(true);
  await expect(call("passages.remove", { version: newer, id })).rejects.toThrow();
  await call("passages.save", { ...input, kind: "memo", body: "시간 확인" });
  expect(load().passages).toMatchObject([
    { id, body: "다시 측정" },
    { kind: "memo", body: "시간 확인" },
  ]);
  await call("passages.remove", { version, id });
  expect(load().passages).toMatchObject([{ kind: "memo", body: "시간 확인" }]);
  expect(load().resume?.scroll).toBe(47);
});
