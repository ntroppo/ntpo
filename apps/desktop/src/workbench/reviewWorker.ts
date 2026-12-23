// @effect-diagnostics nodeBuiltinImport:off - Dedicated serial queue for synchronous SQLite and file reads.
import * as NodeWorkerThreads from "node:worker_threads";
import { Workbench, type Access } from "../../../server/src/research/workbench/Workbench.ts";
import type { Command } from "../../../../packages/research-workbench-core/src/model.ts";
const store = new Workbench(String(NodeWorkerThreads.workerData));
let queue = Promise.resolve();
NodeWorkerThreads.parentPort?.on(
  "message",
  ({ id, command, access }: { id: string; command: Command; access: Access }) => {
    queue = queue.then(async () => {
      const result = await store.call(command, {
        ...access,
        copy: (text) => {
          const signal = new Int32Array(new SharedArrayBuffer(4));
          NodeWorkerThreads.parentPort?.postMessage({ id, copy: text, signal });
          Atomics.wait(signal, 0, 0, 5000);
          if (Atomics.load(signal, 0) !== 1) throw Error("CLIPBOARD_FAILED");
        },
      });
      NodeWorkerThreads.parentPort?.postMessage({ id, result });
    });
  },
);
