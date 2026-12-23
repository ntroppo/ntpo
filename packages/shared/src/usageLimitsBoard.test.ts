import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  UsageLimitSourceId,
  type ServerProvider,
  type ServerProviderUsageWindow,
  type UsageLimitSourceAccount,
} from "@ntpo/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { limitBoard } from "./usageLimitsBoard.ts";

const now = Date.parse("2026-10-29T12:00:00.000Z");
const at = (minutes: number) => DateTime.formatIso(DateTime.makeUnsafe(now + minutes * 60_000));

const window = (
  id: "5h" | "weekly",
  usedPercent: number,
  resetIn: number,
  extra: Partial<ServerProviderUsageWindow> = {},
): ServerProviderUsageWindow => ({
  id,
  kind: id === "5h" ? "session" : "weekly",
  label: id === "5h" ? "5-hour" : "Weekly",
  usedPercent,
  resetsAt: at(resetIn),
  observedAt: at(-1),
  ...extra,
});

function provider(overrides: Partial<ServerProvider>): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make("codex"),
    driver: ProviderDriverKind.make("codex"),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: at(-1),
    models: [],
    slashCommands: [],
    skills: [],
    ...overrides,
  };
}

const proxyAccount = (
  name: string,
  windows: ServerProviderUsageWindow[],
  extra: Partial<UsageLimitSourceAccount> = {},
): UsageLimitSourceAccount => ({
  id: `${name}.json`,
  driver: ProviderDriverKind.make("codex"),
  plan: "pro",
  state: "available",
  usageLimits: { checkedAt: at(-1), windows },
  ...extra,
});

const hub = (accounts: UsageLimitSourceAccount[], error?: string) => ({
  id: UsageLimitSourceId.make("proxy"),
  kind: "cliproxy" as const,
  label: "Team proxy",
  checkedAt: at(-1),
  accounts,
  ...(error === undefined ? {} : { error }),
});

const presentations = (providers: ServerProvider[], sources: ReturnType<typeof hub>[]) =>
  new Map([
    [
      EnvironmentId.make("laptop"),
      {
        entry: { target: { label: "Laptop" } },
        serverConfig: { providers, usageLimitSources: sources },
      },
    ],
  ]);

const localLogin = provider({
  auth: { status: "authenticated", email: "me@example.com", label: "Plus" },
  usageLimits: { checkedAt: at(-1), windows: [window("weekly", 10, 6 * 24 * 60)] },
});

describe("Usage limits board", () => {
  it("keeps proxy accounts apart from this machine's login and never names an account by its file name", () => {
    const { sections } = limitBoard(
      presentations(
        [localLogin],
        [
          hub([
            proxyAccount("alice", [window("5h", 30, 130), window("weekly", 73, 9000)], {
              label: "Alice",
            }),
            proxyAccount("bob", [window("5h", 60, 180)], { plan: undefined }),
          ]),
        ],
      ),
      now,
    );
    const groups = sections[0]?.groups ?? [];
    expect(groups.map((group) => [group.kind, group.title, group.detail])).toEqual([
      ["login", "Signed in on Laptop", undefined],
      ["proxy", "Team proxy", "CLI Proxy"],
    ]);
    const names = groups.flatMap((group) => group.rows.map((row) => row.name));
    expect(names).toEqual([null, "bob", "Alice"]);
    expect(groups[0]?.rows[0]?.email).toBe("me@example.com");
    for (const name of names) expect(name ?? "").not.toMatch(/\.json$/);
    // Every number is quota left: the group's 5-hour column is 100 minus the mean spend.
    expect(groups[1]?.windows.map((column) => [column.label, column.remainingPercent])).toEqual([
      ["5-hour", 55],
      ["Weekly", 27],
    ]);
  });

  it("orders ready accounts by headroom, then blocked by soonest release, then no reading, paused, and signed out", () => {
    const passedReset = window("weekly", 100, -10, { exhausted: true });
    const stale = window("5h", 10, 200, { observedAt: at(-30) });
    const { sections } = limitBoard(
      presentations(
        [],
        [
          hub([
            proxyAccount("ready80", [window("5h", 80, 100)], { label: "p000002" }),
            proxyAccount("ready30", [window("5h", 30, 100), passedReset], { label: "p000001" }),
            proxyAccount("late", [window("5h", 100, 120, { exhausted: true })], {
              label: "p000004",
            }),
            proxyAccount("soon", [window("5h", 100, 60, { exhausted: true })], {
              label: "p000003",
            }),
            proxyAccount("stale", [stale], { label: "p000005" }),
            proxyAccount("paused", [window("weekly", 5, 900)], {
              label: "p000006",
              state: "paused",
            }),
            proxyAccount("reauth", [], { label: "main", state: "reauth" }),
          ]),
        ],
      ),
      now,
    );
    const rows = sections[0]?.groups[0]?.rows ?? [];
    expect(rows.map((row) => [row.name, row.status])).toEqual([
      ["p000001", "ready"],
      ["p000002", "ready"],
      ["p000003", "blocked"],
      ["p000004", "blocked"],
      ["p000005", "unknown"],
      ["p000006", "paused"],
      ["main", "reauth"],
    ]);
    expect(rows[2]?.releaseAt).toBe(now + 60 * 60_000);
    expect(sections[0]?.verdict).toEqual({
      tone: "ready",
      text: "2 of 5 ready · 2 paused or signed out",
    });
  });

  it("says when the next account frees up once every active account is blocked", () => {
    const { sections } = limitBoard(
      presentations(
        [],
        [
          hub([
            proxyAccount("a", [window("5h", 100, 90, { exhausted: true })], { label: "p0000aa" }),
            proxyAccount("b", [window("5h", 100, 45, { exhausted: true })], { label: "p0000bb" }),
          ]),
        ],
      ),
      now,
    );
    expect(sections[0]?.verdict).toEqual({
      tone: "blocked",
      text: "All active accounts blocked · next frees in 45m",
    });
  });

  it("lists a login without a reading once, and not at all when another login reads the same account", () => {
    const failed = (instance: string, email: string) =>
      provider({
        instanceId: ProviderInstanceId.make(instance),
        auth: { status: "authenticated", email },
        usageLimits: {
          checkedAt: at(-1),
          windows: [],
          unavailable: { reason: "probeFailed", message: "Could not read limits." },
        },
      });
    const { sections } = limitBoard(
      presentations(
        [
          failed("a", "Solo@example.com"),
          failed("b", "solo@example.com"),
          failed("c", "me@example.com"),
          localLogin,
        ],
        [],
      ),
      now,
    );
    const rows = sections[0]?.groups.flatMap((group) => group.rows) ?? [];
    expect(rows.map((row) => [row.email, row.status, row.note])).toEqual([
      ["me@example.com", "ready", undefined],
      ["Solo@example.com", "unknown", "Could not read limits."],
    ]);
  });

  it("blocks an account its source just judged exhausted, but not one judged long ago", () => {
    const judged = (ref: string, observedAt: string) =>
      proxyAccount(ref, [window("5h", 30, 100, { observedAt })], {
        label: ref,
        state: "exhausted",
        observedAt,
      });
    const { sections } = limitBoard(
      presentations([], [hub([judged("p00fres", at(-1)), judged("p00stal", at(-30))])]),
      now,
    );
    const rows = sections[0]?.groups[0]?.rows ?? [];
    expect(rows.map((row) => [row.name, row.status, row.releaseAt])).toEqual([
      ["p00fres", "blocked", null],
      ["p00stal", "unknown", null],
    ]);
  });

  it("blocks a no-reading account its source just judged exhausted", () => {
    const { sections } = limitBoard(
      presentations(
        [],
        [
          hub([
            proxyAccount("cli", [], { plan: undefined, state: "exhausted", observedAt: at(-1) }),
          ]),
        ],
      ),
      now,
    );
    expect(sections[0]?.groups[0]?.rows.map((row) => [row.status, row.active])).toEqual([
      ["blocked", true],
    ]);
    expect(sections[0]?.verdict.text).toBe("All active accounts blocked · release time unknown");
  });

  it("shows a notice once when environments with one label report the same source failure", () => {
    const host = {
      entry: { target: { label: "Host" } },
      serverConfig: { providers: [], usageLimitSources: [hub([], "it could not be reached")] },
    };
    const { notices } = limitBoard(
      new Map([
        [EnvironmentId.make("a"), host],
        [EnvironmentId.make("b"), host],
        [EnvironmentId.make("c"), host],
      ]),
      now,
    );
    expect(notices).toEqual(["Host · Team proxy: it could not be reached"]);
  });
});
