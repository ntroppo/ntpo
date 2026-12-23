// @effect-diagnostics nodeBuiltinImport:off - A private executable stands in for ssh so the test exercises the real PTY offline.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeEvents from "node:events";
import { expect, it } from "vite-plus/test";
import type { DeviceTerminalEvent, DeviceTerminalOpen } from "@ntpo/contracts";
import { openTerminal, terminalAction } from "./deviceTerminal.ts";

it.skipIf(!NodeFS.existsSync("/bin/sh"))(
  "isolates terminal input, resizes the PTY, drains output before exit and releases it on navigation",
  async () => {
    const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "ntpo-terminal-"));
    const ssh = NodePath.join(dir, "ssh");
    const ready = Promise.withResolvers<void>();
    const done = Promise.withResolvers<number>();
    const id = "21008d4c-9f22-4d61-9d23-b2938a3fdc87";
    const input: DeviceTerminalOpen = {
      id,
      target: { alias: "lab", mode: "shell" },
      cols: 80,
      rows: 24,
    };
    let text = "";
    const sender = Object.assign(new NodeEvents.EventEmitter(), {
      id: 1,
      mainFrame: {},
      isDestroyed: () => false,
      send(_channel: string, payload: unknown) {
        const message = payload as DeviceTerminalEvent;
        if (message.type === "exit") return done.resolve(message.code);
        text += message.data;
        if (text.includes("ready")) ready.resolve();
        queueMicrotask(() => terminalAction({ id, type: "ack" }, sender));
      },
    });
    const event = { sender, senderFrame: sender.mainFrame };
    try {
      NodeFS.writeFileSync(
        ssh,
        '#!/bin/sh\nstty -echo\necho ready\nread -r value\nstty size\necho "accepted $value"\nexit 17\n',
        { mode: 0o700 },
      );
      const stale = { sender, senderFrame: null };
      expect(await openTerminal(ssh, input, stale)).toMatchObject({ kind: "error" });
      expect(await openTerminal(ssh, input, event)).toEqual({ kind: "launched" });
      await ready.promise;
      expect(terminalAction({ id, type: "input", data: "unrelated\r" }, { id: 1 })).toBe(false);
      expect(terminalAction({ id, type: "resize", cols: 96, rows: 30 }, sender)).toBe(true);
      expect(terminalAction({ id, type: "input", data: "test\r" }, sender)).toBe(true);
      expect(await done.promise).toBe(17);
      expect(text).toContain("30 96");
      expect(text).toContain("accepted test");
      expect(terminalAction({ id, type: "close" }, sender)).toBe(false);
      expect(await openTerminal(ssh, input, event)).toEqual({ kind: "launched" });
      sender.emit("did-navigate");
      expect(terminalAction({ id, type: "input", data: "x" }, sender)).toBe(false);
      expect(sender.listenerCount("destroyed")).toBe(0);
    } finally {
      terminalAction({ id, type: "close" }, sender);
      NodeFS.rmSync(dir, { recursive: true, force: true });
    }
  },
);

it.skipIf(!NodeFS.existsSync("/bin/sh"))("opens every terminal of a six-pane layout", async () => {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "ntpo-terminal-"));
  const ssh = NodePath.join(dir, "ssh");
  const sender = Object.assign(new NodeEvents.EventEmitter(), {
    id: 1,
    mainFrame: {},
    isDestroyed: () => false,
    send() {},
  });
  sender.setMaxListeners(0);
  const event = { sender, senderFrame: sender.mainFrame };
  const ids = Array.from({ length: 6 }, (_, n) => `21008d4c-9f22-4d61-9d23-b2938a3fdc8${n}`);
  try {
    NodeFS.writeFileSync(ssh, "#!/bin/sh\nread -r value\n", { mode: 0o700 });
    const results = [];
    for (const id of ids)
      results.push(
        await openTerminal(
          ssh,
          { id, target: { alias: "lab", mode: "shell" }, cols: 80, rows: 24 },
          event,
        ),
      );
    expect(results).toEqual(ids.map(() => ({ kind: "launched" })));
  } finally {
    for (const id of ids) terminalAction({ id, type: "close" }, sender);
    NodeFS.rmSync(dir, { recursive: true, force: true });
  }
});
