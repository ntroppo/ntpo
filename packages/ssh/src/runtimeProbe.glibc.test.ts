// @effect-diagnostics nodeBuiltinImport:off - Runs the real probe script in a shell.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { assert, describe, it } from "@effect/vitest";
import { buildRemoteRuntimeProbeScript } from "./runtimeProbe.ts";

const probe = (getconf: string) => {
  const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "ntpo-glibc-probe-"));
  try {
    const bin = NodePath.join(root, "bin");
    NodeFS.mkdirSync(bin);
    const uname = '#!/bin/sh\nif [ "$1" = -s ]; then echo Linux; else echo x86_64; fi\n';
    NodeFS.writeFileSync(NodePath.join(bin, "uname"), uname, { mode: 0o755 });
    NodeFS.writeFileSync(NodePath.join(bin, "getconf"), `#!/bin/sh\n${getconf}\n`, { mode: 0o755 });
    return NodeChildProcess.spawnSync("/bin/sh", ["-s"], {
      input: buildRemoteRuntimeProbeScript("1.2.3", "runtime"),
      encoding: "utf8",
      env: { ...process.env, HOME: root, PATH: `${bin}:${process.env.PATH ?? ""}` },
    });
  } finally {
    NodeFS.rmSync(root, { recursive: true, force: true });
  }
};

describe("remote glibc check", () => {
  it.each(["2.17", "2.26"])("refuses a host with glibc %s before any upload", (version) => {
    const result = probe(`echo "glibc ${version}"`);
    assert.notEqual(result.status, 0);
    assert.include(result.stderr, `Remote host glibc ${version} is too old for NTPO.`);
  });

  it.each([
    ["glibc 2.27", 'echo "glibc 2.27"'],
    ["glibc 2.39", 'echo "glibc 2.39"'],
    ["musl", "exit 1"],
  ])("lets a host with %s through", (_name, getconf) => {
    const result = probe(getconf);
    assert.equal(result.stderr, "");
    assert.equal(result.status, 0);
  });
});
