// @effect-diagnostics nodeBuiltinImport:off globalDate:off - Local metadata shared between mutually exclusive Electron boot modes.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeCrypto from "node:crypto";
import {
  executionOrbit,
  type ExecutionSnapshot,
  type Observation,
} from "../../../packages/research-workbench-core/src/execution.ts";
import { redact } from "../../../packages/research-workbench-core/src/handoff.ts";
const limit = 2 * 1024 * 1024;
export function loopFile(home: string) {
  return NodePath.join(
    process.env.NTPO_HOME || NodePath.join(home, ".ntpo"),
    process.env.VITE_DEV_SERVER_URL ? "review-dev" : "review",
    "last-execution.json",
  );
}
function validate(value: unknown): ExecutionSnapshot[] {
  if (!Array.isArray(value) || value.length > 1000) throw Error("INVALID_SNAPSHOT");
  const str = (s: string, n = 256) => {
    if (typeof s !== "string" || s.length > n || s.includes("\0")) throw Error("INVALID_SNAPSHOT");
    return s;
  };
  const num = (v: number) => {
    if (!Number.isSafeInteger(v) || Math.abs(v) > 8e15) throw Error("INVALID_SNAPSHOT");
    return v;
  };
  const seen = new Set<string>();
  return value.map((r: ExecutionSnapshot) => {
    if (
      ![
        "failed",
        "uncertain",
        "running",
        "stopping",
        "queued",
        "completed",
        "paused",
        "waiting",
      ].includes(r.status) ||
      !Array.isArray(r.nodes) ||
      r.nodes.length < 2 ||
      r.nodes.length > 8 ||
      !r.projectId ||
      !r.environmentId ||
      !r.studyId ||
      !(r.checked > 0) ||
      r.round < 1
    )
      throw Error("INVALID_SNAPSHOT");
    const key = loopToken(r);
    if (seen.has(key)) throw Error("INVALID_SNAPSHOT");
    seen.add(key);
    const nodes = r.nodes.map((n) => {
      if (
        !["done", "active", "attention", "pending"].includes(n.status) ||
        !["design", "approval", "execute", "verify", "review", "custom"].includes(n.bind)
      )
        throw Error("INVALID_SNAPSHOT");
      return {
        id: str(n.id, 64),
        label: redact(str(n.label, 96)).body,
        status: n.status,
        bind: n.bind,
        sublabel: n.sublabel === null ? null : redact(str(n.sublabel)).body,
      };
    });
    return {
      ...(r.observation ? { observation: cleanObservation(r.observation) } : {}),
      nodes,
      projectId: str(r.projectId),
      environmentId: str(r.environmentId),
      studyId: str(r.studyId),
      runId: str(r.runId),
      title: redact(str(r.title, 500)).body,
      primary: r.primary === true,
      current: str(r.current, 64),
      status: r.status,
      exitCode: r.exitCode === null ? null : num(r.exitCode),
      approval: num(r.approval),
      decisions: num(r.decisions),
      updated: new Date(num(Date.parse(str(r.updated, 32)))).toISOString(),
      checked: num(r.checked),
      round: num(r.round),
    };
  });
}
export function loopToken(s: Pick<ExecutionSnapshot, "environmentId" | "projectId" | "studyId">) {
  return NodeCrypto.createHash("sha256")
    .update(JSON.stringify([s.environmentId, s.projectId, s.studyId]))
    .digest("hex");
}
export function readLoops(file: string) {
  try {
    const stat = NodeFS.lstatSync(file);
    if (!stat.isFile() || stat.size > limit) return [];
    return validate(JSON.parse(NodeFS.readFileSync(file, "utf8")));
  } catch {
    return [];
  }
}
function cleanObservation(o: Observation): Observation {
  const { alias, key, name, checked, state, gpu, gpuDate } = o;
  if (
    typeof alias !== "string" ||
    !/^[a-zA-Z0-9_][a-zA-Z0-9._-]{0,254}$/u.test(alias) ||
    typeof key !== "string" ||
    !/^\$\d{1,12}\|\d{1,12}\|\d{1,12}\|%\d{1,12}$/u.test(key) ||
    typeof name !== "string" ||
    name.length > 128 ||
    !Number.isSafeInteger(checked) ||
    checked < 1 ||
    checked > 8e15 ||
    !["active", "idle", "ended"].includes(state) ||
    !Array.isArray(gpu) ||
    gpu.length > 32 ||
    gpu.some((v) => !Number.isInteger(v) || v < 0 || v > 100) ||
    (gpuDate !== null && (typeof gpuDate !== "string" || gpuDate.length > 32))
  )
    throw Error("INVALID_OBSERVATION");
  return { alias, key, name: redact(name).body, checked, state, gpu, gpuDate };
}
export function saveLoops(file: string, input: unknown, preservePins = false) {
  const tmp = file + "." + NodeCrypto.randomUUID();
  try {
    const rows = validate(input);
    if (preservePins) {
      const pins = new Map(readLoops(file).map((s) => [loopToken(s), s.observation]));
      for (const row of rows) {
        delete row.observation;
        const pin = pins.get(loopToken(row));
        if (pin) row.observation = pin;
      }
    }
    const body = JSON.stringify(rows);
    if (Buffer.byteLength(body) > limit) return false;
    NodeFS.mkdirSync(NodePath.dirname(file), { recursive: true, mode: 0o700 });
    NodeFS.writeFileSync(tmp, body, { mode: 0o600, flag: "wx", flush: true });
    NodeFS.renameSync(tmp, file);
    return true;
  } catch {
    try {
      NodeFS.unlinkSync(tmp);
    } catch {}
    return false;
  }
}
export function loopTarget(file: string, token: string, panel: unknown) {
  const row = readLoops(file).find((s) => loopToken(s) === token);
  if (!row) return null;
  const o = executionOrbit(row);
  if (![o.destination, ...o.other.map((g) => g.deepLink)].some((t) => t.panel === panel))
    return null;
  const { environmentId, projectId, studyId, runId } = row;
  return { environmentId, projectId, studyId, runId, panel: String(panel) };
}
