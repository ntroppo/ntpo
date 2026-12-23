// @effect-diagnostics nodeBuiltinImport:off - Isolated snapshot read/write test.
import { it, expect } from "vite-plus/test";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeOS from "node:os";
import { observe, pinLoop, listPins } from "./ssh/observations.ts";
import { readLoops, saveLoops, loopToken, loopTarget } from "./loopSnapshot.ts";
it("limits the mode bridge to known fields and valid targets", () => {
  const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "ntpo-bridge-"));
  const file = NodePath.join(root, "loops.json");
  const node = { id: "x", label: "Test", status: "active", bind: "execute", sublabel: null };
  const row = {
    environmentId: "local",
    studyId: "test",
    projectId: "p",
    runId: "r",
    nodes: [node, { ...node, id: "b" }],
    current: "x",
    primary: false,
    round: 1,
    updated: "2026-12-01T00:00:00.000Z",
    checked: 456,
    status: "failed",
    title: "title",
    exitCode: 1,
    approval: 1,
    decisions: 0,
    command: "PRIVATE",
  };
  try {
    expect(saveLoops(file, [row])).toBe(true);
    expect(saveLoops(file, [row, row])).toBe(false);
    expect(NodeFS.readFileSync(file, "utf8")).not.toContain("PRIVATE");
    expect(loopTarget(file, loopToken(row), "run")?.runId).toBe("r");
    expect(loopTarget(file, loopToken(row), "approval")?.projectId).toBe("p");
    expect(loopTarget(file, loopToken(row), "compare")).toBeNull();
    expect(loopTarget(file, "unknown", "run")).toBeNull();
    const alias = "lab",
      key = "$2|123|45|%0",
      token = loopToken(row);
    expect(pinLoop(file, token, alias, key)).toBe(false);
    observe(
      file,
      { alias },
      {
        kind: "list",
        panes: [
          {
            key,
            name: "gpu",
            command: "bash",
            window: 0,
            index: 0,
            attached: 0,
            session: "$2",
            dead: false,
          },
        ],
      },
    );
    observe(
      file,
      { alias, pane: key },
      {
        kind: "screen",
        screen: "PRIVATE\n| NVIDIA-SMI 555 |\n| 0 A100 On |\n| 3MiB / 81920MiB | 37% |",
      },
    );
    expect(pinLoop(file, token, alias, key)).toBe(true);
    expect(saveLoops(file, [row], true)).toBe(true);
    observe(file, { alias: "other" }, { kind: "list", panes: [] });
    expect(listPins(file)[0]?.observation).toMatchObject({ state: "idle", gpu: [37] });
    expect(NodeFS.readFileSync(file, "utf8")).not.toContain("PRIVATE");
    observe(file, { alias }, { kind: "list", panes: [] });
    expect(listPins(file)[0]?.observation?.state).toBe("ended");
    expect(pinLoop(file, token, alias, null)).toBe(true);
    expect(listPins(file)[0]?.observation).toBeUndefined();
    NodeFS.writeFileSync(file, "{");
    expect(readLoops(file)).toEqual([]);
  } finally {
    NodeFS.rmSync(root, { recursive: true, force: true });
  }
});
