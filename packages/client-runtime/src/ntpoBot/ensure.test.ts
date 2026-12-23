import { EnvironmentId, ThreadId } from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  NtpoBotUnreachable,
  ntpoBotEnsureFailure,
  initialNtpoBotEnsure,
  retryNtpoBotEnsure,
  settleNtpoBotEnsure,
  startNtpoBotEnsure,
  syncNtpoBotEnsure,
} from "./ensure.ts";

const bot = { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("bot") };
const confirmed = { kind: "confirmed", bot } as const;

describe("ntpo bot ensure", () => {
  it("confirms the answer to the pending request", () => {
    const synced = syncNtpoBotEnsure(initialNtpoBotEnsure, "env:1:true");
    const { machine, token } = startNtpoBotEnsure(synced);
    expect(machine.ensure).toEqual({ state: "pending" });
    expect(settleNtpoBotEnsure(machine, token, confirmed).ensure).toEqual({
      state: "confirmed",
      bot,
    });
  });

  it("starts over at once when the connection changes, ignoring the old answer", () => {
    const { machine, token } = startNtpoBotEnsure(
      syncNtpoBotEnsure(initialNtpoBotEnsure, "env:1:true"),
    );
    const settledOnce = settleNtpoBotEnsure(machine, token, confirmed);
    const reconnected = syncNtpoBotEnsure(settledOnce, "env:2:true");
    expect(reconnected.ensure).toEqual({ state: "idle" });
    expect(syncNtpoBotEnsure(reconnected, "env:2:true")).toBe(reconnected);
  });

  it("drops an answer from before a reconnect even when it arrives last", () => {
    const first = startNtpoBotEnsure(syncNtpoBotEnsure(initialNtpoBotEnsure, "env:1:true"));
    const second = startNtpoBotEnsure(syncNtpoBotEnsure(first.machine, "env:2:true"));
    const answered = settleNtpoBotEnsure(second.machine, second.token, {
      kind: "legacy_active",
    });
    expect(settleNtpoBotEnsure(answered, first.token, confirmed).ensure).toEqual({
      state: "legacy_active",
    });
  });

  it("ignores an answer to a request retried before it settled", () => {
    const first = startNtpoBotEnsure(syncNtpoBotEnsure(initialNtpoBotEnsure, "env:1:true"));
    const retried = retryNtpoBotEnsure(first.machine);
    expect(settleNtpoBotEnsure(retried, first.token, confirmed).ensure).toEqual({ state: "idle" });
  });

  it("applies only the first answer to one request", () => {
    const { machine, token } = startNtpoBotEnsure(
      syncNtpoBotEnsure(initialNtpoBotEnsure, "env:1:true"),
    );
    const settled = settleNtpoBotEnsure(machine, token, { kind: "failed", message: "boom" });
    expect(settleNtpoBotEnsure(settled, token, confirmed).ensure).toEqual({
      state: "failed",
      message: "boom",
    });
  });

  it("stores a real failure and nothing when the connection dropped", () => {
    expect(ntpoBotEnsureFailure(new Error("Intake failed"))).toEqual({ message: "Intake failed" });
    expect(ntpoBotEnsureFailure(new NtpoBotUnreachable())).toEqual({});
    expect(ntpoBotEnsureFailure(new Error(""))).toEqual({});
  });
});
