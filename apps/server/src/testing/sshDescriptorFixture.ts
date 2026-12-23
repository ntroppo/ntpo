// @effect-diagnostics nodeBuiltinImport:off - Runs on its own thread as the SSH descriptor fixture.
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import * as NodeWorkerThreads from "node:worker_threads";

import { ORCHESTRATION_PROTOCOL_VERSION } from "@ntpo/contracts";
import { SSH_RUNTIME_PROTOCOL_VERSION } from "@ntpo/shared/sshRuntimeProtocol";

const drainRestart = process.env["NTPO_TEST_DESCRIPTOR_DRAIN_RESTART"] === "1";
const instanceId = process.env["NTPO_TEST_DESCRIPTOR_INSTANCE_ID"] ?? "failuretestinstance01";
const serverVersion = process.env["NTPO_TEST_DESCRIPTOR_VERSION"] ?? "0.0.0";
const sshRuntimeProtocolVersion = Number(
  process.env["NTPO_TEST_DESCRIPTOR_SSH_PROTOCOL"] ?? String(SSH_RUNTIME_PROTOCOL_VERSION),
);
const orchestrationProtocolVersion = Number(
  process.env["NTPO_TEST_DESCRIPTOR_ORCHESTRATION_PROTOCOL"] ??
    String(ORCHESTRATION_PROTOCOL_VERSION),
);

const descriptor = {
  environmentId: "failure-test-environment",
  label: "failure-test",
  platform: { os: "linux", arch: "x64" },
  serverVersion,
  sshRuntimeProtocolVersion,
  orchestrationProtocolVersion,
  instanceId,
  capabilities: { repositoryIdentity: true, drainRestart },
};

if (process.env["NTPO_TEST_DESCRIPTOR_CRASH"] === "1") {
  throw new Error("fixture crash probe");
}

const server = NodeHttp.createServer((request, response) => {
  if (request.url === "/.well-known/ntpo/environment") {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(descriptor));
    return;
  }
  if (request.url === "/.well-known/ntpo/runtime/drain") {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ status: "drained", instanceId, forced: true }));
    return;
  }
  response.writeHead(404);
  response.end();
});

const readyFile = process.env["NTPO_TEST_DESCRIPTOR_READY_FILE"];

server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  if (typeof address !== "object" || address === null) {
    throw new Error("the descriptor fixture did not get a TCP address");
  }
  if (readyFile !== undefined) {
    NodeFS.writeFileSync(readyFile, `${String(address.port)}\n`);
  }
  NodeWorkerThreads.parentPort?.postMessage({ port: address.port });
});
