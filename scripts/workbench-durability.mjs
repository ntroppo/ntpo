import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeOS from "node:os";
import * as NodeChildProcess from "node:child_process";
import * as NodeAssert from "node:assert";
import { Workbench } from "../apps/server/src/research/workbench/Workbench.ts";
import { sampleStudy, span } from "../packages/research-workbench-core/src/index.ts";

function client(store, projectId) {
  return async (method, input = {}, access = {}) => {
    const result = await store.call(
      {
        projectId,
        method,
        input,
        expectedRevision: store.project(projectId)?.revision ?? 0,
        requestId: crypto.randomUUID(),
      },
      access,
    );
    if (!result.ok) throw Error(method + " " + result.code);
    return result.data;
  };
}
if (process.argv[2] === "child") {
  const root = process.argv[3],
    projectId = process.argv[4];
  const store = new Workbench(root),
    call = client(store, projectId);
  const preview = await call("imports.preview", { sample: true });
  const version = await call("imports.commit", { name: projectId, handle: preview.id });
  const claim = await call("claims.create", {
    version,
    kind: "observation",
    text: "확인",
    source: { file: "report.md", locator: span(sampleStudy().text, 2, 4) },
  });
  const decision = await call("claims.decide", {
    claim,
    version,
    status: "rejected",
    reason: "확인 필요",
  });
  const checkpoint = await call("checkpoints.save", { version, name: "확정" });
  // A terminated Windows process can lose bytes still in the stdout pipe.
  // Keep the expected IDs separate from the SQLite database being verified.
  NodeFS.writeFileSync(
    NodePath.join(root, projectId + ".expected.json"),
    JSON.stringify({ version, claim, decision, checkpoint }),
    { flag: "wx", flush: true },
  );
  process.kill(process.pid, "SIGKILL");
} else {
  const root = NodeFS.realpathSync.native(
    NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "ntpo-검토 테스트-")),
  );
  try {
    const expected = new Map();
    for (let n = 0; n < 30; n++) {
      const id = "sample-" + n;
      const run = NodeChildProcess.spawnSync(
        process.execPath,
        [import.meta.filename, "child", root, id],
        { encoding: "utf8" },
      );
      if (run.error) throw run.error;
      NodeAssert.strict.ok(
        run.signal === "SIGKILL" || (run.signal === null && run.status !== 0),
        run.stderr,
      );
      const receipt = NodePath.join(root, id + ".expected.json");
      NodeAssert.strict.ok(
        NodeFS.existsSync(receipt),
        run.stderr || "Missing committed IDs for " + id,
      );
      expected.set(id, JSON.parse(NodeFS.readFileSync(receipt, "utf8")));
      NodeFS.unlinkSync(receipt);
    }
    for (let n = 0; n < 10; n++) {
      const store = new Workbench(root);
      try {
        NodeAssert.strict.equal(store.home().length, 30);
        NodeAssert.strict.equal(store.db.prepare("PRAGMA foreign_key_check").get(), undefined);
        for (const [id, want] of expected) {
          const state = store.load(id);
          NodeAssert.strict.deepEqual(
            state.claims.map((c) => c.id),
            [want.claim],
          );
          NodeAssert.strict.deepEqual(
            state.versions.map((v) => v.id),
            [want.version],
          );
          NodeAssert.strict.deepEqual(
            state.decisions.map((d) => d.id),
            [want.decision],
          );
          NodeAssert.strict.deepEqual(
            state.checkpoints.map((c) => c.id),
            [want.checkpoint],
          );
          NodeAssert.strict.deepEqual(state.checkpoints[0].decisions, [want.decision]);
          NodeAssert.strict.equal(
            (await client(store, id)("document", { version: want.version, file: "report.md" }))
              .text,
            sampleStudy().text,
          );
        }
      } finally {
        store.db.close();
      }
    }
    console.log(
      "PASS 30 abrupt worker terminations, 10 local reopens, 300 verified records per entity",
    );
    const store = new Workbench(root),
      call = client(store, "prj-bench");
    try {
      const file = NodePath.join(root, "벤치 표.csv");
      const block = "x".repeat(290);
      const row = (n) => [n, n % 100, "ms", "d", "x", "a", "b", "c", "e", block].join(",") + "\n";
      NodeFS.writeFileSync(file, "id,time,unit,device,scope,dataset,stat,batch,model,note\n");
      for (let n = 0; n < 100000; n += 1000)
        NodeFS.appendFileSync(file, Array.from({ length: 1000 }, (_, i) => row(n + i)).join(""));
      NodeAssert.strict.ok(NodeFS.statSync(file).size >= 30 * 1024 * 1024);
      const start = performance.now();
      const preview = await call("imports.preview", { text: "표" }, { paths: [file] });
      const t1 = performance.now();
      NodeAssert.strict.equal(preview.files[1].rows.length, 100);
      const version = await call("imports.commit", { name: "표", handle: preview.id });
      const t2 = performance.now();
      const doc = await call("document", { version, file: "벤치 표.csv" });
      NodeAssert.strict.equal(doc.rows.length, 100001);
      NodeAssert.strict.equal(doc.rows.at(-1)[0], "99999");
      console.log(
        JSON.stringify({
          bytes: NodeFS.statSync(file).size,
          previewMs: t1 - start,
          commitMs: t2 - t1,
          readMs: performance.now() - t2,
        }),
      );
    } finally {
      store.db.close();
    }
  } finally {
    NodeFS.rmSync(root, { force: true, recursive: true });
  }
}
