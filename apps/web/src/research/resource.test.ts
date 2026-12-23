import { describe, expect, it } from "vite-plus/test";

import type { ResearchResult } from "./client";
import { deferred } from "./fixtures.testkit";
import { createRequestGate, createResource, refreshResources, resourceFor } from "./resource";

describe("research resources", () => {
  it("loads once when the first view subscribes", async () => {
    let loads = 0;
    const gate = deferred<ResearchResult<string>>();
    const resource = createResource(() => {
      loads += 1;
      return gate.promise;
    });
    const stopA = resource.subscribe(() => undefined);
    const stopB = resource.subscribe(() => undefined);
    expect(loads).toBe(1);
    expect(resource.getSnapshot().loading).toBe(true);
    gate.resolve({ ok: true, value: "compass" });
    await gate.promise;
    await Promise.resolve();
    expect(resource.getSnapshot()).toEqual({ value: "compass", failure: null, loading: false });
    stopA();
    stopB();
  });

  it("ignores a late response that arrives after a newer read", async () => {
    const first = deferred<ResearchResult<string>>();
    const second = deferred<ResearchResult<string>>();
    const queue = [first.promise, second.promise];
    const resource = createResource(() => queue.shift() ?? second.promise);
    const older = resource.refresh();
    const newer = resource.refresh();
    second.resolve({ ok: true, value: "revision 5" });
    await newer;
    first.resolve({ ok: true, value: "revision 4" });
    await older;
    expect(resource.getSnapshot().value).toBe("revision 5");
  });

  it("keeps a mutation result over a read that was already in flight", async () => {
    const read = deferred<ResearchResult<string>>();
    const resource = createResource(() => read.promise);
    const pending = resource.refresh();
    resource.set("after mutation");
    read.resolve({ ok: true, value: "before mutation" });
    await pending;
    expect(resource.getSnapshot().value).toBe("after mutation");
  });

  it("keeps the last value and records the failure when a re-read fails", async () => {
    const results: Array<ResearchResult<string>> = [
      { ok: true, value: "v1" },
      { ok: false, failure: { kind: "research", reason: "storage", message: "disk" } },
    ];
    const resource = createResource(async () => results.shift() ?? results[0]!);
    await resource.refresh();
    await resource.refresh();
    expect(resource.getSnapshot()).toMatchObject({
      value: "v1",
      failure: { kind: "research", reason: "storage" },
    });
  });

  it("refreshes every cached view under a key prefix after a mutation", async () => {
    const owner = {};
    let reads = 0;
    const load = async (): Promise<ResearchResult<number>> => ({ ok: true, value: ++reads });
    const active = resourceFor(owner, "inbox:p1:active", load);
    const hold = resourceFor(owner, "inbox:p1:hold", load);
    const other = resourceFor(owner, "inbox:p2:active", load);
    await refreshResources(owner, "inbox:p1");
    expect(active.getSnapshot().value).not.toBeNull();
    expect(hold.getSnapshot().value).not.toBeNull();
    expect(other.getSnapshot().value).toBeNull();
  });

  it("issues increasing request ids and treats only the newest as current", () => {
    const gate = createRequestGate();
    const a = gate.begin();
    const b = gate.begin();
    expect(gate.isCurrent(a)).toBe(false);
    expect(gate.isCurrent(b)).toBe(true);
    gate.invalidate();
    expect(gate.isCurrent(b)).toBe(false);
  });
});
