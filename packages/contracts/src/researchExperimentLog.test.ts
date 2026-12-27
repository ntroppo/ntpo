import * as Schema from "effect/Schema";
import { expect, it } from "vite-plus/test";

import { clientRpcRequiredScopes } from "./clientRpcPermissions.ts";
import { ExperimentLogEntry, ExperimentLogSetDeletedInput } from "./researchExperimentLog.ts";
import { WS_METHODS, WsExperimentLogRpcGroup } from "./rpc.ts";
import { ServerConfig } from "./server.ts";

const projectId = "project-a";
const entry = {
  entryId: "run-1",
  verdict: "failure",
  doNotRetry: true,
  title: "Larger batch",
  createdAt: "2026-12-27T00:00:00Z",
};

it("accepts 50 local entries per import and rejects larger batches or missing IDs", () => {
  const rpc = WsExperimentLogRpcGroup.requests.get(WS_METHODS.researchExperimentLogImport);
  if (!rpc) throw new Error("Experiment log import is not registered");
  const decode = Schema.decodeUnknownSync(rpc.payloadSchema);
  const entries = Array.from({ length: 50 }, (_, i) => ({ ...entry, entryId: String(i) }));
  const batch = { projectId, entries, autoInject: false };
  expect(decode(batch)).toEqual(batch);
  expect(() => decode({ projectId, entries: [...entries, entry] })).toThrow();
  expect(() => decode({ projectId, entries: [{ ...entry, entryId: undefined }] })).toThrow();
});

it("requires positive integer revisions for stored entries, deletion and restoration", () => {
  const decodeEntry = Schema.decodeUnknownSync(ExperimentLogEntry);
  const decodeChange = Schema.decodeUnknownSync(ExperimentLogSetDeletedInput);
  const stored = { ...entry, projectId, updatedAt: entry.createdAt, measured: false };
  const change = { projectId, entryId: entry.entryId, deleted: false };
  expect(decodeEntry({ ...stored, revision: 1 }).revision).toBe(1);
  expect(decodeChange({ ...change, expectedRevision: 1 }).deleted).toBe(false);
  expect(() => decodeChange({ ...change, deleted: true })).toThrow();
  for (const revision of [0, -1, 1.5]) {
    expect(() => decodeEntry({ ...stored, revision })).toThrow();
    expect(() => decodeChange({ ...change, expectedRevision: revision })).toThrow();
  }
});

it("allows readers to list experiments and requires operate permission for all writes", () => {
  expect(clientRpcRequiredScopes(WS_METHODS.researchExperimentLogList, {})).toEqual([
    "orchestration:read",
  ]);
  for (const method of [
    WS_METHODS.researchExperimentLogPut,
    WS_METHODS.researchExperimentLogSetDeleted,
    WS_METHODS.researchExperimentLogSettingsSet,
    WS_METHODS.researchExperimentLogImport,
  ]) {
    expect(clientRpcRequiredScopes(method, {})).toEqual(["orchestration:operate"]);
  }
});

it("leaves experiment log support unspecified for older servers", () => {
  const decode = Schema.decodeUnknownSync(
    Schema.Struct({ experimentLog: ServerConfig.fields.experimentLog }),
  );
  expect(decode({})).toEqual({});
  expect(decode({ experimentLog: true })).toEqual({ experimentLog: true });
  expect(() => decode({ experimentLog: "true" })).toThrow();
});
