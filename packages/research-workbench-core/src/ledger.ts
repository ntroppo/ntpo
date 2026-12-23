// @effect-diagnostics nodeBuiltinImport:off - The offline worker hashes canonical JSON without a network or browser runtime.
import * as NodeCrypto from "node:crypto";
import type { Workspace, Claim } from "./model.ts";
export type Profile = { id: string; name: string; url: string };
export const kinds = [
  "claims",
  "evidence",
  "decisions",
  "questions",
  "replies",
  "checkpoints",
] as const;
type Kind = (typeof kinds)[number];
type Body = {
  project: string;
  actor: Profile;
  version: string;
  claim: string;
  claimVersion?: string;
  kind: Kind;
  record: Record<string, unknown>;
};
export type Entry = Body & { id: string };
export function check(ok: unknown): asserts ok {
  if (!ok) throw Error("INVALID_LEDGER");
}
function canonical(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(canonical);
  if (x && typeof x === "object")
    return Object.fromEntries(
      Object.entries(x)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, canonical(v)]),
    );
  return x;
}
const hash = (x: unknown) =>
  NodeCrypto.createHash("sha256")
    .update(JSON.stringify(canonical(x)))
    .digest("hex");
export const claimKey = (c: Claim) => hash([c.kind, c.text, c.source, c.quote]);
const digest = /^[a-f0-9]{64}$/u;
const key = /^[a-zA-Z0-9_-]{1,128}$/u;
const text = (s: unknown) => typeof s === "string" && s.length <= 100000 && !s.includes("\0");
function fields(r: Record<string, unknown>, keys: string) {
  const allowed = keys.split(" ");
  check(
    Object.keys(r).every((k) => allowed.includes(k)) && allowed.every((k) => Object.hasOwn(r, k)),
  );
}
export function profile(a: Profile) {
  fields(a, "id name url");
  check(
    /^[a-f0-9]{32}$/u.test(a.id) &&
      text(a.name) &&
      a.name.trim() &&
      a.name.length <= 64 &&
      text(a.url) &&
      (!a.url ||
        /^https:\/\/(?:github\.com\/[a-zA-Z0-9-]{1,39}|orcid\.org\/\d{4}-\d{4}-\d{4}-\d{3}[\dX])\/?$/u.test(
          a.url,
        )),
  );
  return a;
}
function source(x: unknown) {
  const s = x as Claim["source"];
  check(s && text(s.file) && s.file && !/[\\/]/u.test(s.file) && s.locator);
  const l = s.locator;
  switch (l.kind) {
    case "markdown_span":
      check([l.byteStart, l.byteEnd, l.line].every(Number.isSafeInteger));
      break;
    case "csv_cell":
    case "csv_rows":
      check([l.record, l.column, l.endRecord ?? 0].every(Number.isSafeInteger));
      break;
    case "json_pointer":
      check(text(l.path));
      break;
    case "image_region":
      check([l.x, l.y, l.w, l.h].every(Number.isFinite));
      break;
    default:
      throw Error("INVALID_LEDGER");
  }
}
function validate(e: Entry) {
  fields(
    { ...e },
    "id project actor version claim kind record" + (e.claimVersion ? " claimVersion" : ""),
  );
  if (e.claimVersion) check(e.kind === "replies" && digest.test(e.claimVersion));
  const { record: r, kind: k } = e;
  profile(e.actor);
  check(
    key.test(e.project) &&
      digest.test(e.version) &&
      kinds.includes(k) &&
      r &&
      text(r.id) &&
      text(r.version) &&
      key.test(String(r.id)) &&
      key.test(String(r.version)),
  );
  check(k === "checkpoints" ? e.claim === "" : digest.test(e.claim));
  const strings = (s: string) => s.split(" ").every((n) => text(r[n]));
  const ids = (x: unknown) => Array.isArray(x) && x.every((v) => text(v) && key.test(v));
  switch (k) {
    case "claims":
      check(
        strings("text quote parent kind") &&
          ["observation", "comparison", "causal", "generalization"].includes(String(r.kind)) &&
          claimKey(r as unknown as Claim) === e.claim,
      );
      source(r.source);
      break;
    case "evidence":
      check(
        strings("claim excerpt digest role") &&
          digest.test(String(r.digest)) &&
          ["support", "counter", "reference", "control"].includes(String(r.role)),
      );
      source(r);
      break;
    case "decisions":
      check(
        strings("claim status reason scope created prev digest") &&
          digest.test(String(r.digest)) &&
          ["supported", "needs_evidence", "rejected"].includes(String(r.status)) &&
          ids(r.evidence),
      );
      break;
    case "questions":
      check(strings("claim body resolution checkpoint") && (!r.counterId || text(r.counterId)));
      break;
    case "replies":
      check(
        strings("question kind body author created") &&
          ["agree", "counter", "question", "response"].includes(String(r.kind)),
      );
      break;
    case "checkpoints":
      check(strings("name created chart") && ids(r.decisions));
      break;
  }
  if (["decisions", "replies", "checkpoints"].includes(k))
    check(Number.isFinite(Date.parse(String(r.created))));
}
export function parseEntry(line: string, project: string) {
  check(line.length <= 1024 * 1024);
  const e = JSON.parse(line) as Entry;
  check(e && e.project === project);
  const { id, ...body } = e;
  check(digest.test(id) && hash(body) === id);
  validate(e);
  return e;
}
export function ledger(s: Workspace, actor: Profile) {
  const events: Entry[] = [];
  for (const kind of kinds)
    for (const row of s[kind]) {
      const version = s.versions.find((v) => v.id === row.version)?.hash;
      const ref =
        "claim" in row
          ? row.claim
          : "question" in row
            ? s.questions.find((q) => q.id === row.question)?.claim
            : row.id;
      const claim = s.claims.find((c) => c.id === ref);
      check(version && (kind === "checkpoints" || claim));
      const earlier =
        claim && claim.version !== row.version
          ? s.versions.find((v) => v.id === claim.version)?.hash
          : undefined;
      const record = JSON.parse(JSON.stringify(row)) as Record<string, unknown>;
      const body = {
        project: s.project.id,
        actor,
        ...(earlier ? { claimVersion: earlier } : {}),
        version,
        kind,
        claim: claim ? claimKey(claim) : "",
        record,
      };
      const event = { ...body, id: hash(body) };
      validate(event);
      events.push(event);
    }
  return events;
}
