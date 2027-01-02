import { expect, it } from "@effect/vitest";
import { EnvironmentId, ProviderInstanceId, ThreadId } from "@ntpo/contracts";
import type { McpInvocationScope } from "./McpInvocationContext.ts";
import { McpResponseHandleStore } from "./mcpResponseHandleStore.ts";

const caller = {
  environmentId: EnvironmentId.make("environment"),
  thread: {
    threadId: ThreadId.make("thread"),
    providerInstanceId: ProviderInstanceId.make("codex"),
    providerSessionId: "session",
  },
  client: undefined,
  issuedAt: 1,
  capabilities: new Set<never>(),
  requestNamespace: "provider",
} satisfies McpInvocationScope;

it("isolates environment, thread, provider session and external client session", () => {
  const store = new McpResponseHandleStore();
  const client = {
    ...caller,
    thread: undefined,
    client: { sessionId: "session", label: "Agent", access: "read-only" },
  } satisfies McpInvocationScope;
  const handle = store.put(caller, "private")!;
  expect(
    store.get({ ...caller, environmentId: EnvironmentId.make("other") }, handle),
  ).toBeUndefined();
  expect(
    store.get(
      { ...caller, thread: { ...caller.thread, threadId: ThreadId.make("other") } },
      handle,
    ),
  ).toBeUndefined();
  expect(
    store.get({ ...caller, thread: { ...caller.thread, providerSessionId: "other" } }, handle),
  ).toBeUndefined();
  expect(store.get(client, handle)).toBeUndefined();
  const external = store.put(client, "client")!;
  expect(
    store.get({ ...client, client: { ...client.client, sessionId: "other" } }, external),
  ).toBeUndefined();
  expect(store.get(client, external)?.toString()).toBe("client");
  expect(store.get(caller, handle)?.toString()).toBe("private");
  expect(store.put({ ...caller, thread: undefined }, "unowned")).toBeUndefined();
});

it("expires even recently read results ten minutes after issue", () => {
  let now = 0;
  const store = new McpResponseHandleStore(() => now);
  const handle = store.put(caller, "expires")!;
  now = 599_999;
  expect(store.get(caller, handle)?.toString()).toBe("expires");
  now++;
  expect(store.get(caller, handle)).toBeUndefined();
});

it("evicts the least recently read of 64 entries and ignores foreign reads", () => {
  const store = new McpResponseHandleStore();
  const handles = Array.from({ length: 64 }, (_, i) => store.put(caller, String(i))!);
  expect(store.get(caller, handles[0]!)?.toString()).toBe("0");
  store.get({ ...caller, thread: undefined }, handles[1]!);
  store.put(caller, "new");
  expect(store.get(caller, handles[1]!)).toBeUndefined();
  expect(store.get(caller, handles[0]!)?.toString()).toBe("0");
});

it("budgets UTF-8 bytes and refuses an uncacheable payload without evicting valid results", () => {
  const store = new McpResponseHandleStore();
  const full = "🌎".repeat(4 * 1024 * 1024);
  const handle = store.put(caller, full)!;
  expect(store.put(caller, full + "x")).toBeUndefined();
  expect(store.get(caller, handle)?.length).toBe(16 * 1024 * 1024);
  store.put(caller, "x");
  expect(store.get(caller, handle)).toBeUndefined();
});
