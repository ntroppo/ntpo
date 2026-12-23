import * as NodeAssert from "node:assert/strict";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { statFile } from "@electron/asar";

const executable = process.env.REVIEW_BINARY;
const evidence = process.env.REVIEW_EVIDENCE;
if (!executable || !evidence) throw Error("Set REVIEW_BINARY and REVIEW_EVIDENCE");
const windows = executable.toLowerCase().endsWith(".exe");
const resources = NodePath.resolve(
  NodePath.dirname(executable),
  windows ? "resources" : "../Resources",
);
const entries = {
  desktop: "apps/desktop/dist-electron/boot.cjs",
  preload: "apps/desktop/dist-electron/preload.cjs",
  worker: "apps/desktop/dist-electron/workbench/reviewWorker.cjs",
  client: "apps/server/dist/client/index.html",
};
const sizes = {};
for (const [key, file] of Object.entries(entries)) {
  const archive = windows && key === "client" ? "server.asar" : "app.asar";
  // ASAR splits virtual directories using the host path separator.
  const info = statFile(NodePath.join(resources, archive), NodePath.normalize(file));
  NodeAssert.ok(info?.size > 0, archive + "/" + file);
  sizes[archive + "/" + file] = info.size;
}
const unpacked = NodePath.join(resources, "app.asar.unpacked");
const native = NodeFS.readdirSync(unpacked, { recursive: true }).filter((file) =>
  file.endsWith(".node"),
);
const expected = windows ? "keyring.win32-x64-msvc.node" : "keyring.darwin-arm64.node";
const keyring = native.find((file) => NodePath.basename(file) === expected);
NodeAssert.ok(keyring, expected);
const moduleFile = NodePath.join(unpacked, keyring);
if (windows) {
  for (const file of [executable, moduleFile]) {
    const header = Buffer.alloc(4096);
    const fd = NodeFS.openSync(file, "r");
    try {
      NodeFS.readSync(fd, header);
    } finally {
      NodeFS.closeSync(fd);
    }
    const pe = header.readUInt32LE(0x3c);
    NodeAssert.equal(header.readUInt32LE(pe), 0x4550);
    NodeAssert.equal(header.readUInt16LE(pe + 4), 0x8664);
  }
}
const report = {
  resources: sizes,
  native,
  sqlite: "node:sqlite in Electron. See acceptance.json for runtime and query checks.",
};
console.log(JSON.stringify(report));
NodeFS.mkdirSync(evidence, { recursive: true });
NodeFS.writeFileSync(NodePath.join(evidence, "package.json"), JSON.stringify(report, null, 2));
