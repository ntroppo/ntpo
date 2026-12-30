// @effect-diagnostics nodeBuiltinImport:off - Private executables stand in for ssh and tmux to run the real remote script offline.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";
import {
  classifyPaneTail,
  closeTmuxPane,
  closeTmuxSession,
  deviceTerminalArgs,
  panes,
  readRemoteTmux,
  tmuxArgs,
  tmuxAttachArgs,
  tmuxClosePaneArgs,
  tmuxCloseSessionArgs,
} from "./tmux.ts";
const alias = "lab-host";
const pane = "$60|1795491246|23458|%68";
it("reads bounded logs only for a retained, exited tmux pane", () => {
  const list = tmuxArgs({ alias })!;
  expect(list).toContain("BatchMode=yes");
  expect(list).toContain("StrictHostKeyChecking=yes");
  expect(list.at(-1)).toContain("list-panes");
  const capture = tmuxArgs({ alias, pane })!;
  expect(capture.at(-1)).toContain("display-message");
  expect(capture.at(-1)).toContain("#{pane_dead}");
  expect(capture.at(-1)).toContain(pane + "|1' || exit 45; ");
  expect(capture.at(-1)).toContain("capture-pane -p -J -S -500 -t '%68'");
  expect(capture.at(-1)).not.toMatch(/send-keys|attach|new-session|kill|select-pane/);
});
it("does not interpolate names or option-like aliases into commands", () => {
  for (const invalid of ["-p", "-oProxyCommand=x", "a\nb", "a@b", "x;foo", ""])
    expect(tmuxArgs({ alias: invalid })).toBeNull();
  for (const invalid of [pane + ";echo", pane + "\n", pane + "'", "gpu", "%68", ""])
    expect(tmuxArgs({ alias, pane: invalid })).toBeNull();
});
it("distinguishes windows and handles noisy logins and control characters", () => {
  const one = pane + "|1|0|0|0|qsub|gpu\u001b[31m";
  const result = panes(["welcome", one, one, "$64|1|1|%74|2|1|0|0|codex|ond|lab"].join("\n"));
  expect(result).toHaveLength(2);
  expect(result[0]).toMatchObject({
    session: "$60",
    name: "gpu",
    command: "qsub",
    attached: 1,
    dead: false,
  });
  expect(result[1]).toMatchObject({ window: 1, name: "ond|lab" });
});

it("attaches an interactive terminal to the exact checked pane without detaching existing clients", () => {
  const argv = tmuxAttachArgs({ alias, pane })!;
  expect(argv).toContain("-t");
  expect(argv).toContain("StrictHostKeyChecking=yes");
  expect(argv).toContain("ForwardAgent=no");
  expect(argv).toContain("ControlPath=none");
  expect(argv.at(-2)).toBe(alias);
  expect(argv.at(-1)).toContain(pane);
  expect(argv).toContain("EscapeChar=none");
  expect(argv.at(-1)).toContain("|| exit 45; exec tmux attach-session -E -t '$60:.%68'");
  expect(argv.at(-1)).not.toMatch(/send-keys|select-pane|select-window|new-session|detach-client/);
  expect(tmuxAttachArgs({ alias: "-F", pane })).toBeNull();
  expect(tmuxAttachArgs({ alias, pane: pane + ";exit" })).toBeNull();
});

it("never attaches a background output log as a shell", () => {
  expect(tmuxAttachArgs({ alias, pane: "job-20261216-120000-abcde123" })).toBeNull();
});

it("closes only the exact checked pane and rejects anything else", () => {
  const argv = tmuxClosePaneArgs({ alias, pane })!;
  expect(argv.at(-2)).toBe(alias);
  expect(argv).toContain("StrictHostKeyChecking=yes");
  expect(argv.at(-1)).toContain("#{pane_dead}");
  expect(argv.at(-1)).toContain(pane + "|0' || exit 45; tmux kill-pane -t '%68'");
  expect(argv.at(-1)).not.toMatch(/kill-session|kill-server|kill-window|kill-pane -a/);
  for (const invalid of ["-F", "-oProxyCommand=x", "a\nb", "a@b", "x;foo", ""])
    expect(tmuxClosePaneArgs({ alias: invalid, pane })).toBeNull();
  for (const invalid of [
    pane + ";exit",
    pane + "\n",
    pane + "'",
    "%68",
    "gpu",
    "",
    "job-20261216-120000-aBcd1234",
  ])
    expect(tmuxClosePaneArgs({ alias, pane: invalid })).toBeNull();
});

it("rejects a session request without a checked tmux pane", () => {
  const script = tmuxCloseSessionArgs({ alias, pane })?.at(-1);
  expect(script).toContain("'$60|1795491246|23458' || exit 45; tmux kill-session -t '$60'");
  expect(script).not.toMatch(/kill-server|kill-session -a/);
  for (const invalid of ["-F", "-oProxyCommand=x", "a\nb", "a@b", "x;foo", ""])
    expect(tmuxCloseSessionArgs({ alias: invalid, pane })).toBeNull();
  for (const invalid of [pane + ";exit", pane + "\n", pane + "'", "$60", "gpu", "", "job-1"])
    expect(tmuxCloseSessionArgs({ alias, pane: invalid })).toBeNull();
});

it("keeps task creation separate from discovery and plain terminal launches", () => {
  const script = deviceTerminalArgs({ alias, mode: "task" })!;
  expect(script).toContain("StrictHostKeyChecking=yes");
  expect(script.at(-1)).toContain("tmux new-session");
  expect(script.at(-1)).toContain("nohup sh");
  expect(script.at(-1)).toContain("read -r command");
  expect(deviceTerminalArgs({ alias: "-F", mode: "shell" })).toBeNull();
  expect(deviceTerminalArgs({ alias, mode: "shell" })?.at(-1)).not.toMatch(/nohup|tmux/);
  expect(tmuxArgs({ alias })?.at(-1)).not.toMatch(
    /new-session|mkdir|nohup|send-keys|attach-session/,
  );
});

it("finds the plain terminal a person attached to tmux from", () => {
  const terminal = "21008d4c-9f22-4d61-9d23-b2938a3fdc87";
  const other = "$61|1795491246|23458|%70";
  expect(deviceTerminalArgs({ alias, mode: "shell" }, terminal)?.at(-1)).toBe(
    `exec env NTPO_TERMINAL=${terminal} "$SHELL" -l`,
  );
  expect(deviceTerminalArgs({ alias, mode: "shell" }, "$(id)")).toBeNull();
  const [attached, untouched] = panes(
    [
      pane + "|1|0|0|0|codex|train",
      other + "|1|0|0|0|bash|notes",
      `ntpo-client|${terminal}|${pane}`,
      `ntpo-client|$(id)|${other}`,
      `ntpo-client|${terminal}|$9|1|1|%1`,
    ].join("\n"),
  );
  expect(attached?.terminals).toEqual([terminal]);
  expect(untouched?.terminals).toBeUndefined();
});

it("reads the folder each pane works in", () => {
  const script = tmuxArgs({ alias })?.at(-1);
  expect(script).toContain("ntpo-cwd|");
  expect(script).toContain("#{pane_current_path}");

  const other = "$61|1795491246|23458|%70";
  const third = "$62|1795491246|23458|%71";
  const rows = panes(
    [
      pane + "|1|0|0|0|codex|train",
      other + "|1|0|0|0|claude|notes",
      third + "|1|0|0|0|bash|shell",
      `ntpo-cwd|${pane}|/data/my runs/a|b`,
      `ntpo-cwd|${other}|~/notes`,
      `ntpo-cwd|${third}|not a path`,
      "ntpo-cwd|$9|1|1|%1|/data/unknown",
    ].join("\n"),
  );
  expect(rows.map((row) => row.cwd)).toEqual(["/data/my runs/a|b", "~/notes", undefined]);
});

it("classifies tmux agent pane tails into approval, working, waiting_input, idle, and running", () => {
  expect(
    classifyPaneTail("codex", ["Run git push origin main?", "Allow once / Allow always", "[Y/n]"]),
  ).toEqual({
    agentState: "needs_approval",
    preview: "[Y/n]",
  });

  for (const prompt of [
    "Do you want to proceed?",
    "Would you like to run npm test?",
    "Allow once",
    "Permission required",
    "Press Enter to confirm",
    "Run this command?",
  ]) {
    expect(classifyPaneTail("claude", [prompt]).agentState, prompt).toBe("needs_approval");
  }

  expect(
    classifyPaneTail("singularity", [
      "evaluating checkpoint 3...",
      "working on summary",
      "done.",
      "Singularity>",
    ]).agentState,
  ).toBe("idle");
  expect(
    classifyPaneTail("bash", ["running tests", "ok", "researcher@gpu-box:~$"]).agentState,
  ).toBe("idle");
  expect(tmuxArgs({ alias: "gpu-01" })!.at(-1)).toContain("awk 'NF' | tail -n 20");

  expect(
    classifyPaneTail("claude", ["Editing FleetPage.tsx", "⠋ Thinking… (esc to interrupt)"]),
  ).toEqual({
    agentState: "working",
    preview: "Editing FleetPage.tsx",
  });

  expect(
    classifyPaneTail("codex", [
      "Finished updating the benchmark script.",
      "────────────────────────",
      "› ",
      "? for shortcuts · 84% context left",
    ]),
  ).toEqual({
    agentState: "waiting_input",
    preview: "Finished updating the benchmark script.",
  });

  expect(classifyPaneTail("bash", ["researcher@gpu-box:~$"])).toEqual({
    agentState: "idle",
    preview: "researcher@gpu-box:~$",
  });

  expect(classifyPaneTail("qsub", ["Job 481202 running on gpu-node-02"])).toEqual({
    agentState: "running",
    preview: "Job 481202 running on gpu-node-02",
  });

  const parsed = panes(
    [
      pane + "|1|0|0|0|codex|ond",
      "ntpo-pane-tail|" + pane,
      "Ready for your next instruction.",
      "› ",
      "ntpo-pane-end",
    ].join("\n"),
  );
  expect(parsed).toMatchObject([
    {
      key: pane,
      command: "codex",
      agentState: "waiting_input",
      preview: "Ready for your next instruction.",
    },
  ]);
});

it.each([
  ["Singularity> 1;2c0;276;0c"],
  ["Singularity> \u001b[?1;2c\u001b[>0;276;0c"],
  ["Singularity> ?1;2c>0;276;0c"],
  ["Singularity>1;2c"],
  ["0;276;0c"],
  ["^[[?62;1;4c^[[24;80R"],
  ["(base) $ 1;2c"],
  ["n"],
  ["n", "y", "Singularity>"],
])(
  "shows no preview when a pane holds only terminal replies, stray keys and bare prompts: %j",
  (...lines) => {
    expect(classifyPaneTail("qsub", lines)).toEqual({ agentState: "running" });
  },
);

it("shows the last real line above terminal replies and stray keys", () => {
  expect(
    classifyPaneTail("qsub", ["epoch 3/10 loss=0.412", "n", "Singularity> 1;2c0;276;0c"]),
  ).toEqual({ agentState: "running", preview: "epoch 3/10 loss=0.412" });
});

it.each([
  "Singularity> python train.py --lr 1e-4",
  "job 481202 used 2c and 16;32 GB",
  "tensor shape 1;2cm, code 20;30c",
  "progress 100%",
  "n=3 runs finished",
  "researcher@gpu-box:~/exp$",
])("keeps a real line as it is: %s", (line) => {
  expect(classifyPaneTail("qsub", [line]).preview).toBe(line);
});

it("does not take a leaked terminal reply for an input prompt", () => {
  expect(classifyPaneTail("qsub", ["Job 481202 started", ">0;276;0c"])).toEqual({
    agentState: "running",
    preview: "Job 481202 started",
  });
});

it("treats a quiet Grok Build pane as an agent waiting for the person", () => {
  expect(classifyPaneTail("grok", ["Done. Two files changed."]).agentState).toBe("waiting_input");
});

it.each([
  ["gpu", ["(base) rintern01@gpu01:~$"]],
  ["coss_agpu", ["[user@node01 ~]$"]],
  ["singularity", ["Singularity>"]],
  ["apptainer", ["Apptainer>"]],
  ["python3", ["Python 3.12.3", ">>>"]],
  ["python", ["In [1]:"]],
])("treats %s sitting at an idle prompt as idle", (command, lines) => {
  expect(classifyPaneTail(command, lines).agentState).toBe("idle");
});

it("keeps a GPU wrapper running while real job output is shown", () => {
  expect(classifyPaneTail("coss_agpu", ["epoch 3/10 loss=0.412"]).agentState).toBe("running");
});

it("reports a running Codex as working when a draft and its footer sit below the status line", () => {
  expect(
    classifyPaneTail("codex", [
      "• Checked both benchmark candidates.",
      "",
      "• Compacting context (2s • esc to interrupt)",
      "  └ Making room to continue.",
      "",
      "› draft of the next message",
      "",
      "  GPT-6.3-Astra persistent · ~/workspace · Benchmark review",
      "  tab to queue message",
    ]),
  ).toEqual({ agentState: "working", preview: "└ Making room to continue." });

  // A long draft pushes the status line out of reach; Codex offers to queue only during a turn.
  expect(
    classifyPaneTail("codex", [
      "• Working (12s • esc to interrupt)",
      "› first line",
      ...Array.from({ length: 12 }, (_, index) => `line ${index}`),
      "  tab to queue message",
    ]).agentState,
  ).toBe("working");
});

it("only reads outputs of well-formed background jobs and reports their state", () => {
  const key = "job-20261216-120000-aBcd1234";
  expect(
    panes(
      [
        "ntpo-job|" + key + "|done",
        "ntpo-job|../../other|running",
        "ntpo-job|" + key + "|failed",
      ].join("\n"),
    ),
  ).toMatchObject([{ key, jobState: "done", dead: true }]);
  expect(tmuxArgs({ alias, pane: key })?.at(-1)).toContain("tail -c 120000");
  for (const input of [key + "/../../file", key + ";echo", key + "\n", "job-"])
    expect(tmuxArgs({ alias, pane: input })).toBeNull();
});

it("marks the pane a session shows now", () => {
  const rows = panes(
    [
      "$1|1|100|%0|1|0|0|010|bash|train",
      "$1|1|100|%1|1|1|0|011|codex|train",
      "$1|1|100|%2|1|2|0|101|bash|train",
    ].join("\n"),
  );
  expect(rows.map((row) => [row.dead, row.active ?? false])).toEqual([
    [false, false],
    [false, true],
    [true, false],
  ]);
});

async function withFakeTmux<T>(tmux: string, run: (ssh: string, home: string) => Promise<T>) {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "ntpo-tmux-"));
  try {
    const bin = NodePath.join(dir, "bin");
    const jobs = NodePath.join(dir, ".local/state/ntpo/jobs/job-20261216-120000-aBcd1234");
    NodeFS.mkdirSync(bin);
    NodeFS.mkdirSync(jobs, { recursive: true });
    NodeFS.writeFileSync(NodePath.join(jobs, "exit"), "0\n");
    NodeFS.writeFileSync(NodePath.join(bin, "tmux"), "#!/bin/sh\n" + tmux, { mode: 0o700 });
    const ssh = NodePath.join(dir, "ssh");
    NodeFS.writeFileSync(
      ssh,
      `#!/bin/sh\nfor script; do :; done\nHOME='${dir}' PATH='${bin}':"$PATH" exec /bin/sh -c "$script"\n`,
      { mode: 0o700 },
    );
    return await run(ssh, dir);
  } finally {
    NodeFS.rmSync(dir, { recursive: true, force: true });
  }
}

const listWithFakeTmux = (tmux: string) =>
  withFakeTmux(tmux, (ssh) => readRemoteTmux(ssh, { alias }));

/** Closes `pane` on a host whose tmux reports `identity` for it, and returns the calls tmux got. */
const closeWithFakeTmux = (identity: string, close = closeTmuxPane) =>
  withFakeTmux(
    `echo "$*" >>"$HOME/calls"\nif [ "$1" = display-message ]; then echo '${identity}'; fi\n`,
    async (ssh, home) => ({
      result: await close(ssh, { alias, pane }),
      calls: NodeFS.readFileSync(NodePath.join(home, "calls"), "utf8").trimEnd().split("\n"),
    }),
  );

it.skipIf(!NodeFS.existsSync("/bin/sh"))(
  "closes a pane that is still the same and leaves a changed or ended one alone",
  async () => {
    const closed = await closeWithFakeTmux(pane + "|0");
    expect(closed.result).toEqual({ kind: "closed" });
    expect(closed.calls.slice(1)).toEqual(["kill-pane -t %68"]);

    for (const identity of ["$60|1795491246|99999|%68|0", pane + "|1", ""]) {
      const stale = await closeWithFakeTmux(identity);
      expect(stale.result).toEqual({ kind: "error", code: "stale" });
      expect(stale.calls).toHaveLength(1);
    }
  },
);

it.skipIf(!NodeFS.existsSync("/bin/sh"))(
  "ends the same session only, never one that took over its id",
  async () => {
    const closed = await closeWithFakeTmux("$60|1795491246|23458", closeTmuxSession);
    expect(closed.result).toEqual({ kind: "closed" });
    expect(closed.calls.slice(1)).toEqual(["kill-session -t $60"]);

    for (const identity of ["$60|1795491246|99999", "$60|1795499999|23458", ""]) {
      const stale = await closeWithFakeTmux(identity, closeTmuxSession);
      expect(stale.result).toEqual({ kind: "error", code: "stale" });
      expect(stale.calls).toHaveLength(1);
    }
  },
);

it.skipIf(!NodeFS.existsSync("/bin/sh"))(
  "regression: a host with tmux but no running sessions lists its jobs and keeps tmux available",
  async () => {
    const empty = await listWithFakeTmux(
      'echo "no server running on /tmp/tmux-1000/default" >&2\nexit 1\n',
    );
    expect(empty).toEqual({
      kind: "list",
      multiplexer: true,
      panes: [expect.objectContaining({ key: "job-20261216-120000-aBcd1234", jobState: "done" })],
    });
    expect(await listWithFakeTmux("exit 3\n")).toEqual({ kind: "error", code: "ssh" });
  },
);
