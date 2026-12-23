// @effect-diagnostics nodeBuiltinImport:off - Real isolated SQLite and file fixtures.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import { expect, it } from "vite-plus/test";
import { Workbench } from "./Workbench.ts";
import type { Preview } from "../../../../../packages/research-workbench-core/src/model.ts";
import { setup } from "./Workbench.testkit.ts";

it("reviews two equal values in different rows of a fresh local CSV from immutable evidence", async () => {
  using ctx = setup();
  const { w, call, tmp } = ctx;
  const dir = NodePath.join(tmp, "실험 결과 (1)");
  NodeFS.mkdirSync(dir);
  const file = "측정 결과.CsV".normalize("NFD");
  const paths = [NodePath.join(dir, "보고서.MD"), NodePath.join(dir, file)];
  NodeFS.writeFileSync(paths[0]!, "# 테스트 전용");
  NodeFS.writeFileSync(paths[1]!, "조건,지연 시간\r\nA,0.3000\r\nB,0.3000\r\n");
  const project = "prj-conditions";
  const run = (method: string, input: Record<string, unknown>) => call(method, input, {}, project);
  const preview = (await call("imports.preview", {}, { paths }, project)) as Preview;
  const version = await run("imports.commit", { name: "테스트", handle: preview.id });
  for (const path of paths) NodeFS.unlinkSync(path);
  const cell = (record: number, column = 2) => ({
    version,
    file,
    record,
    column,
    quote: "999",
  });
  const observe = (record: number, column?: number) =>
    run("claims.observeCell", cell(record, column));
  await expect(observe(1)).rejects.toThrow("INVALID_CELL");
  await expect(observe(2, 1)).rejects.toThrow("INVALID_CELL");
  await expect(observe(4)).rejects.toThrow("INVALID_CELL");
  const a = await observe(2);
  expect(await observe(2)).toBe(a);
  const b = await observe(3);
  expect(b).not.toBe(a);
  await run("claims.decide", { version, claim: b, status: "rejected", reason: "조건 B만 제외" });
  const state = w.load(project);
  expect(state.claims).toHaveLength(2);
  expect(state.claims[0]).toMatchObject({ kind: "observation", quote: "0.3000" });
  expect(state.evidence).toHaveLength(2);
  expect(await run("evidence.resolve", { id: state.evidence[1]?.id })).toMatchObject({
    text: "0.3000",
    source: { claim: b, file, locator: { kind: "csv_cell", record: 3, column: 2 } },
  });
  expect(state.decisions).toMatchObject([{ claim: b, reason: "조건 B만 제외" }]);
  await ctx.seed();
  await expect(call("claims.observeCell", cell(2))).rejects.toThrow("CROSS_PROJECT_REF");
  expect(ctx.load().claims).toHaveLength(0);
});
it("remembers only a valid offline project across connections and honours home and deletion", async () => {
  using ctx = setup();
  const { w, call, projectId } = ctx;
  await ctx.seed();
  expect(await call("projects.lastOpen")).toBeNull();
  await call("projects.remember");
  const reopened = new Workbench(w.root);
  try {
    expect(
      await reopened.call({
        projectId: "home",
        method: "projects.lastOpen",
        input: {},
        requestId: "test",
        expectedRevision: 0,
      }),
    ).toMatchObject({ ok: true, data: projectId });
  } finally {
    reopened.db.close();
  }
  await expect(call("projects.remember", {}, {}, "missing")).rejects.toThrow("CROSS_PROJECT_REF");
  expect(await call("projects.lastOpen")).toBe(projectId);
  await call("projects.remember", {}, {}, "home");
  expect(await call("projects.lastOpen")).toBeNull();
  await call("projects.remember");
  await call("projects.delete", { name: "속도 비교" });
  expect(await call("projects.lastOpen")).toBeNull();
});
it("rejects ambiguous attachment names without rewriting the original spelling or following links", async () => {
  using ctx = setup();
  const body = NodePath.join(ctx.tmp, "보고서.md");
  const first = NodePath.join(ctx.tmp, "측정.csv");
  const second = NodePath.join(ctx.tmp, "측정".normalize("NFD") + ".CSV");
  NodeFS.writeFileSync(body, "# 테스트 전용");
  NodeFS.writeFileSync(first, "조건,값\nA,1");
  NodeFS.writeFileSync(second, "조건,값\nB,2");
  await expect(ctx.call("imports.preview", {}, { paths: [body, first, second] })).rejects.toThrow(
    "FILE_COUNT",
  );
  const alias = NodePath.join(ctx.tmp, "alias");
  NodeFS.symlinkSync(ctx.tmp, alias, "junction");
  await expect(
    ctx.call("imports.preview", {}, { paths: [NodePath.join(alias, "보고서.md")] }),
  ).rejects.toThrow("INVALID_PATH");
});

it("restores existing v215 backups without requiring a saved desktop window", async () => {
  using previous = setup();
  using current = setup();
  const version = await previous.seed();
  previous.w.db.exec("DROP TABLE rw_last_open");
  await current.seed();
  await current.call("projects.remember");
  const backup = await previous.call("storage.backup", {}, { destination: previous.tmp });
  await current.call("storage.restore", {}, { destination: String(backup) });
  expect(current.load().versions[0]?.id).toBe(version);
  expect(await current.call("projects.lastOpen")).toBeNull();
  await current.call("projects.remember");
  expect(await current.call("projects.lastOpen")).toBe(current.projectId);
  previous.w.db.exec("CREATE TABLE unexpected(id INTEGER)");
  const invalid = await previous.call("storage.backup", {}, { destination: previous.tmp });
  await expect(
    current.call("storage.restore", {}, { destination: String(invalid) }),
  ).rejects.toThrow("INVALID_BACKUP");
  expect(await current.call("projects.lastOpen")).toBe(current.projectId);
});

it("keeps the local window selection out of portable v215 backups", async () => {
  using ctx = setup();
  await ctx.seed();
  await ctx.call("projects.remember");
  const backup = await ctx.call("storage.backup", {}, { destination: ctx.tmp });
  using snapshot = new NodeSqlite.DatabaseSync(NodePath.join(String(backup), "review.sqlite"), {
    readOnly: true,
  });
  expect(
    snapshot.prepare("SELECT 1 FROM sqlite_schema WHERE name='rw_last_open'").get(),
  ).toBeUndefined();
  expect(await ctx.call("projects.lastOpen")).toBe(ctx.projectId);
});
