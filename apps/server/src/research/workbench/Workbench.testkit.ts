// @effect-diagnostics nodeBuiltinImport:off - Real isolated SQLite and file fixtures.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeCrypto from "node:crypto";
import { Workbench, type Access } from "./Workbench.ts";
import type { Preview } from "../../../../../packages/research-workbench-core/src/model.ts";

export function setup() {
  const tmp = NodeFS.mkdtempSync(
    NodePath.join(NodeFS.realpathSync.native(NodeOS.tmpdir()), "ntpo-검토 "),
  );
  const w = new Workbench(NodePath.join(tmp, "data"));
  const projectId = "sample-test";
  const call = async (
    method: string,
    input: Record<string, unknown> = {},
    access: Access = {},
    project = projectId,
    expectedRevision = w.project(project)?.revision ?? 0,
    requestId: string = NodeCrypto.randomUUID(),
  ) => {
    const result = await w.call(
      { method, input, projectId: project, expectedRevision, requestId },
      access,
    );
    if (!result.ok) throw Error(result.code);
    return result.data;
  };
  const load = () => w.load(projectId);
  const seed = async (v2 = false) => {
    const preview = (await call("imports.preview", { sample: true, v2 })) as Preview;
    return (await call("imports.commit", { handle: preview.id, name: "속도 비교" })) as string;
  };
  return {
    w,
    tmp,
    call,
    seed,
    load,
    projectId,
    [Symbol.dispose]() {
      w.db.close();
      NodeFS.rmSync(tmp, { recursive: true, force: true, maxRetries: 4 });
    },
  };
}
