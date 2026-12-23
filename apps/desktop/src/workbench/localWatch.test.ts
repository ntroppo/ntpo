// @effect-diagnostics nodeBuiltinImport:off - Real temporary filesystem fixtures.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeOS from "node:os";
import { it, expect, vi } from "vite-plus/test";
import { scanLocalFolder, LocalWatchManager } from "./localWatch.ts";
import type { WatchCandidate } from "../../../../packages/research-workbench-core/src/model.ts";

function fixture() {
  const dir = NodeFS.mkdtempSync(
    NodePath.join(NodeFS.realpathSync.native(NodeOS.tmpdir()), "watch-"),
  );
  const bookmark = { dir, pattern: "*", depth: 0 } as const;
  const file = (name: string, mb = 0) => {
    const target = NodePath.join(dir, name);
    NodeFS.writeFileSync(target, "hello");
    if (mb) NodeFS.truncateSync(target, mb * 1024 * 1024);
    return target;
  };
  return {
    dir,
    file,
    bookmark,
    [Symbol.dispose]: () => NodeFS.rmSync(dir, { recursive: true, force: true }),
  };
}
it("limits recursion to one level and matches prefixes against file names", () => {
  using f = fixture();
  NodeFS.mkdirSync(NodePath.join(f.dir, "child", "deep"), { recursive: true });
  for (const name of ["report.md", "~$temp.csv", "child/run.csv", "child/deep/x.json", ".done"])
    f.file(name);
  expect(scanLocalFolder(f.bookmark).files.map((x) => x.name)).toEqual(["report.md"]);
  const scan = scanLocalFolder({ ...f.bookmark, pattern: "run*", depth: 1, marker: ".done" });
  expect(scan.files.map((x) => x.name)).toEqual(["child/run.csv"]);
  expect(scan.markerFound).toBe(true);
  expect(scan.totalBytes).toBe(5);
});
it("rejects linked roots, children, markers and files", () => {
  using f = fixture();
  using outside = fixture();
  const link = NodePath.join(f.dir, "x.csv");
  NodeFS.symlinkSync(outside.file("out.csv"), link);
  expect(() => scanLocalFolder(f.bookmark)).toThrow("INVALID_PATH");
  NodeFS.unlinkSync(link);
  NodeFS.symlinkSync(outside.dir, link);
  expect(() => scanLocalFolder({ ...f.bookmark, dir: link })).toThrow("INVALID_PATH");
  expect(() => scanLocalFolder({ ...f.bookmark, depth: 1 })).toThrow("INVALID_PATH");
  NodeFS.renameSync(link, NodePath.join(f.dir, ".done"));
  expect(() => scanLocalFolder({ ...f.bookmark, marker: ".done" })).toThrow("INVALID_PATH");
});
it("enforces file count, body, attachment and total limits without reading sparse files", () => {
  using f = fixture();
  for (let i = 0; i < 21; i++) f.file(i + ".csv");
  expect(() => scanLocalFolder(f.bookmark)).toThrow("FILE_COUNT");
  using large = fixture();
  const body = large.file("report.md", 6);
  expect(() => scanLocalFolder(large.bookmark)).toThrow("BODY_LIMIT");
  NodeFS.unlinkSync(body);
  const big = large.file("a.csv", 51);
  expect(() => scanLocalFolder(large.bookmark)).toThrow("INVALID_FILE");
  NodeFS.truncateSync(big, 50 * 1024 * 1024);
  for (let i = 0; i < 4; i++) large.file(i + ".csv", 50);
  expect(() => scanLocalFolder(large.bookmark)).toThrow("TOTAL_LIMIT");
});
it("closes watchers and reports an error if the watched root disappears", async () => {
  using f = fixture();
  const error = Promise.withResolvers<WatchCandidate>();
  const manager = new LocalWatchManager(
    (c) => {
      if (c.status === "error") error.resolve(c);
    },
    5000,
    1,
  );
  try {
    manager.set("p", f.bookmark);
    NodeFS.rmdirSync(f.dir);
    expect(await error.promise).toMatchObject({ status: "error", errorCode: "INVALID_PATH" });
    NodeFS.mkdirSync(f.dir);
    expect(manager.scan("p").status).toBe("idle");
  } finally {
    manager.close();
  }
});
it("emits ready once for a stable subfolder change and rejects a stale stage", async () => {
  using f = fixture();
  NodeFS.mkdirSync(NodePath.join(f.dir, "child"));
  const ready = Promise.withResolvers<WatchCandidate>();
  const notify = vi.fn((c: WatchCandidate) => {
    if (c.status === "ready") ready.resolve(c);
  });
  const manager = new LocalWatchManager(notify, 10, 1);
  try {
    manager.set("p", { ...f.bookmark, depth: 1 });
    const path = f.file("child/a.csv");
    const candidate = await ready.promise;
    expect(manager.ready("p", candidate.fingerprint).files[0]?.name).toBe("child/a.csv");
    expect(notify.mock.calls.map(([c]) => c.status)).toEqual(["idle", "writing", "ready"]);
    NodeFS.appendFileSync(path, "changed");
    expect(() => manager.ready("p", candidate.fingerprint)).toThrow("SOURCE_CHANGED");
    expect(manager.set("p", { ...f.bookmark, paused: true }).status).toBe("idle");
    manager.remove("p");
    expect(manager.ids()).toEqual([]);
  } finally {
    manager.close();
  }
});

it("accepts only dialog capabilities and rechecks marker, project and fingerprint at staging", async () => {
  using f = fixture();
  const { WatchService, validateStage } = await import("./watchService.ts");
  const { Workbench } = await import("../../../server/src/research/workbench/Workbench.ts");
  using storage = fixture();
  const store = new Workbench(storage.dir);
  const handles = new Map();
  const service = new WatchService(
    (command, access) => store.call(command, access),
    async () => f.dir,
    handles,
    () => {},
  );
  const id = "prj-test";
  let n = 0;
  const command = (method: string, input: Record<string, unknown> = {}, projectId = id) => ({
    method,
    projectId,
    input,
    requestId: String(++n),
    expectedRevision: store.project(id)?.revision ?? 0,
  });
  try {
    const first = await store.call(command("imports.preview", { text: "first" }));
    if (!first.ok) throw Error(first.code);
    const saved = await store.call(
      command("imports.commit", { handle: (first.data as { id: string }).id, name: "Test" }),
    );
    expect(saved.ok).toBe(true);
    const file = f.file("report.md");
    f.file(".done");
    const choice = await service.call(
      command("watch.choose", { marker: ".done", dir: storage.dir }),
    );
    if (!choice.ok) throw Error(choice.code);
    const { handle } = choice.data as { handle: string };
    expect(choice.data).toMatchObject({ fileCount: 1, names: ["report.md"], totalBytes: 5 });
    expect(await service.call(command("watch.bind", { dir: f.dir }))).toMatchObject({
      code: "HANDLE_EXPIRED",
    });
    expect(await service.call(command("watch.bind", { handle }, "prj-other"))).toMatchObject({
      code: "HANDLE_EXPIRED",
    });
    const bound = await service.call(command("watch.bind", { handle }));
    if (!bound.ok) throw Error(bound.code);
    const { fingerprint } = bound.data as WatchCandidate;
    expect(bound.data).toMatchObject({ status: "ready", dir: f.dir });
    expect(await service.call(command("watch.stage", { fingerprint: "fake" }))).toMatchObject({
      code: "SOURCE_CHANGED",
    });
    expect(await service.call(command("watch.stage", { fingerprint }))).toMatchObject({
      ok: true,
      data: { names: ["report.md"] },
    });
    const stage = [...handles.values()][0];
    NodeFS.appendFileSync(file, "!");
    expect(() => validateStage(stage.localWatch)).toThrow("SOURCE_CHANGED");
    expect(await service.call(command("watch.dismiss", { fingerprint }))).toMatchObject({
      code: "SOURCE_CHANGED",
    });
    f.file(".done");
    const rescan = await service.call(command("watch.scan"));
    if (!rescan.ok) throw Error(rescan.code);
    const next = (rescan.data as WatchCandidate[])[0]!;
    expect(
      await service.call(command("watch.dismiss", { fingerprint: next.fingerprint })),
    ).toMatchObject({ data: { status: "idle" } });
    expect(await service.call(command("watch.pause", { paused: true }))).toMatchObject({
      ok: true,
    });
    expect(store.project(id)?.localWatch?.paused).toBe(true);
    expect(await service.call(command("watch.pause", { paused: false }))).toMatchObject({
      data: { status: "idle" },
    });
    expect(await service.call(command("watch.unbind"))).toMatchObject({ ok: true });
    expect(store.project(id)?.localWatch).toBeUndefined();
  } finally {
    service.close();
    store.db.close();
  }
});
