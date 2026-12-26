import { EnvironmentId, ProviderInstanceId, ThreadId, type DesktopTmuxPane } from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  buildSshHandoffPrompt,
  canSafelyCloseTmuxPane,
  matchProjectForTmuxCwd,
  pickResumedThreadForPane,
  tmuxAgentDriver,
  tmuxCwdLabel,
} from "./tmuxChatTakeover";

const pane = (over: Partial<DesktopTmuxPane> = {}): DesktopTmuxPane => ({
  key: "$1|1|100|%1",
  session: "$1",
  name: "train",
  window: 0,
  index: 0,
  command: "claude",
  attached: 0,
  dead: false,
  ...over,
});

describe("tmuxAgentDriver", () => {
  it.each([
    ["claude", "claudeAgent"],
    ["/usr/local/bin/Claude --continue", "claudeAgent"],
    ["codex", "codex"],
    ["grok", null],
    ["agy", null],
    ["bash", null],
    ["", null],
  ])("maps %j to %j", (command, driver) => {
    expect(tmuxAgentDriver(pane({ command }))).toBe(driver);
  });

  it("offers nothing for an ended pane or a background job", () => {
    expect(tmuxAgentDriver(pane({ dead: true }))).toBeNull();
    expect(tmuxAgentDriver(pane({ jobState: "running" }))).toBeNull();
  });
});

describe("canSafelyCloseTmuxPane", () => {
  it.each([
    ["waiting_input", true],
    ["idle", true],
    ["needs_approval", false],
    ["working", false],
    ["running", false],
  ] as const)("answers a live %s pane with %s", (agentState, safe) => {
    expect(canSafelyCloseTmuxPane(pane({ agentState }))).toBe(safe);
  });

  it("refuses a pane whose state is unknown, an ended pane, and every background job", () => {
    expect(canSafelyCloseTmuxPane(pane())).toBe(false);
    for (const agentState of ["waiting_input", "idle"] as const) {
      expect(canSafelyCloseTmuxPane(pane({ agentState, dead: true }))).toBe(false);
      for (const jobState of ["running", "done", "failed", "unknown"] as const)
        expect(canSafelyCloseTmuxPane(pane({ agentState, jobState }))).toBe(false);
    }
  });
});

describe("tmuxCwdLabel", () => {
  it.each([
    ["/data/runs/bench", "train", "bench"],
    ["/data/my runs//", "train", "my runs"],
    ["/data/Train/", "train", null],
    ["/", "train", null],
    ["", "train", null],
    [undefined, "train", null],
  ])("labels %j beside a pane named %j as %j", (cwd, name, label) => {
    expect(tmuxCwdLabel(cwd, name)).toBe(label);
  });
});

describe("matchProjectForTmuxCwd", () => {
  const environmentId = EnvironmentId.make("gpu-01");
  const project = {
    environmentId,
    workspaceRoot: "/data/bench",
    archivedAt: null,
  };

  it("finds the project whose folder is exactly the pane's folder", () => {
    const parent = { ...project, workspaceRoot: "/data" };
    expect(matchProjectForTmuxCwd([parent, project], environmentId, "/data/bench/")).toBe(project);
    expect(matchProjectForTmuxCwd([parent, project], environmentId, "/data/bench/src")).toBeNull();
    expect(matchProjectForTmuxCwd([project], environmentId, "/data/Bench")).toBeNull();
  });

  it("skips archived and scratch projects and other servers", () => {
    const others = [
      { ...project, archivedAt: "2026-12-01T00:00:00.000Z" },
      { ...project, isScratch: true as const },
      { ...project, environmentId: EnvironmentId.make("gpu-02") },
    ];
    expect(matchProjectForTmuxCwd(others, environmentId, "/data/bench")).toBeNull();
  });
});

describe("pickResumedThreadForPane", () => {
  const thread = (id: string, instance: string, day: number, model = "") => ({
    id: ThreadId.make(id),
    providerInstanceId: ProviderInstanceId.make(instance),
    modelSelection: { instanceId: ProviderInstanceId.make(instance), model },
    archivedAt: null as string | null,
    updatedAt: `2026-12-${String(day).padStart(2, "0")}T00:00:00.000Z`,
  });
  const none = new Set<string>();

  it("prefers what this import added, then the latest activity", () => {
    const threads = [
      thread("import:claude:known", "claude", 20),
      thread("import:claude:new-old", "claude", 5),
      thread("import:claude:new-late", "claude", 10),
    ];
    const pick = (beforeIds: ReadonlySet<string>) =>
      pickResumedThreadForPane(threads, {
        driver: "claudeAgent",
        matchingInstanceIds: new Set(["claude"]),
        beforeIds,
      })?.id;
    expect(pick(new Set(["import:claude:known"]))).toBe("import:claude:new-late");
    expect(pick(new Set(threads.map(({ id }) => id)))).toBe("import:claude:known");
  });

  it("ignores archived threads, threads started in ntpo, and other providers", () => {
    const threads = [
      { ...thread("import:claude:gone", "claude", 20), archivedAt: "2026-12-21T00:00:00.000Z" },
      thread("native", "claude", 20),
      thread("import:codex:other", "codex", 20),
    ];
    expect(
      pickResumedThreadForPane(threads, {
        driver: "claudeAgent",
        matchingInstanceIds: new Set(["claude"]),
        beforeIds: none,
      }),
    ).toBeNull();
  });

  it("trusts the server's provider instances over names", () => {
    const threads = [
      thread("import:work:a", "work", 5, "claude-opus-5-5"),
      thread("import:claude:b", "claude", 20),
    ];
    expect(
      pickResumedThreadForPane(threads, {
        driver: "claudeAgent",
        matchingInstanceIds: new Set(["work"]),
        beforeIds: none,
      })?.id,
    ).toBe("import:work:a");
  });

  it("falls back to the instance or model name when the server lists no instance", () => {
    const threads = [
      thread("import:work:claude", "work", 5, "claude-opus-5-5"),
      thread("import:lab:gpt", "lab", 6, "gpt-5.4"),
      thread("import:codex-2:x", "codex-2", 4),
    ];
    const pick = (driver: "claudeAgent" | "codex", list = threads) =>
      pickResumedThreadForPane(list, { driver, matchingInstanceIds: none, beforeIds: none })?.id;
    expect(pick("claudeAgent")).toBe("import:work:claude");
    expect(pick("codex")).toBe("import:lab:gpt");
    expect(pick("codex", threads.slice(2))).toBe("import:codex-2:x");
  });
});

describe("buildSshHandoffPrompt", () => {
  it("names the server, session and folder in the person's language", () => {
    const target = pane({ cwd: "/data/bench" });
    const korean = buildSshHandoffPrompt({ alias: "lab-host", pane: target, ko: true });
    const english = buildSshHandoffPrompt({ alias: "lab-host", pane: target, ko: false });
    for (const prompt of [korean, english]) {
      expect(prompt).toContain("lab-host");
      expect(prompt).toContain('"train"');
      expect(prompt).toContain("/data/bench");
    }
    expect(korean).toContain("해 주세요");
    expect(english).not.toMatch(/[가-힣]/u);
  });

  it("leaves the folder out when tmux did not report one", () => {
    for (const ko of [true, false]) {
      const prompt = buildSshHandoffPrompt({ alias: "lab-host", pane: pane(), ko });
      expect(prompt).not.toMatch(/undefined|폴더|folder/u);
    }
  });
});
