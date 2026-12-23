// @effect-diagnostics nodeBuiltinImport:off - The test reads the web workbench sources directly.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";
import {
  exposedReviewMethods,
  offlineWindows,
  reviewMethodAllowed,
  validReviewCommand,
} from "./offline.ts";

it("coalesces activations and waits for the previous store to exit before opening another window", async () => {
  const windows: {
    destroyed: boolean;
    minimized: boolean;
    focused: boolean;
    closed: ReturnType<typeof Promise.withResolvers<void>>;
  }[] = [];
  const controller = offlineWindows(() => {
    const state = {
      destroyed: false,
      minimized: false,
      focused: false,
      closed: Promise.withResolvers<void>(),
    };
    windows.push(state);
    return {
      win: {
        isDestroyed: () => state.destroyed,
        isMinimized: () => state.minimized,
        restore: () => {
          state.minimized = false;
        },
        show: () => {},
        focus: () => {
          state.focused = true;
        },
      },
      loaded: Promise.resolve(),
      disposed: state.closed.promise,
    };
  });
  await Promise.all([controller.present(), controller.present()]);
  expect(windows).toHaveLength(1);
  const initial = windows[0]!;
  initial.minimized = true;
  initial.focused = false;
  await controller.present();
  expect(initial).toMatchObject({ minimized: false, focused: true });
  for (let index = 0; index < 3; index++) {
    const current = windows[index]!;
    current.destroyed = true;
    const reopen = Promise.all([controller.present(), controller.present()]);
    await Promise.resolve();
    expect(windows).toHaveLength(index + 1);
    current.closed.resolve();
    await reopen;
    expect(windows).toHaveLength(index + 2);
  }
  windows[3]!.destroyed = true;
  const last = controller.present();
  controller.stop();
  windows[3]!.closed.resolve();
  await last;
  expect(windows).toHaveLength(4);
});

it("rejects invalid review envelopes and forged file access before opening any native dialog", () => {
  const valid = {
    method: "imports.choose",
    input: {},
    projectId: "prj-local",
    requestId: "one",
    expectedRevision: 0,
  };
  expect(validReviewCommand(valid)).toBe(true);
  for (const patch of [
    { method: "watch.save" },
    { method: "shell.openExternal" },
    { method: "__proto__" },
    { projectId: "" },
    { requestId: 1 },
    { expectedRevision: -1 },
    { expectedRevision: 0.5 },
    { input: [] },
    { input: null },
    { input: { paths: ["/tmp/test.md"] } },
    { method: "imports.preview", input: { handle: 5 } },
    { method: "report.export", input: { text: [], destination: "report.md" } },
    { method: "draft.copy", input: { text: 42 } },
    { method: "claims.observeCell", input: { file: "../../outside.csv", record: 2, column: 1 } },
  ])
    expect(validReviewCommand({ ...valid, ...patch })).toBe(false);
  expect(
    validReviewCommand({
      ...valid,
      method: "claims.observeCell",
      input: { file: "측정 결과.CSV", record: 2, column: 1 },
    }),
  ).toBe(true);
});

it("exposes every review method the workbench page sends over the bridge", () => {
  const dir = NodePath.join(import.meta.dirname, "../../../web/src/research/workbench");
  const files = NodeFS.readdirSync(dir).filter(
    (name) => /\.tsx?$/u.test(name) && !/\.test\.tsx?$/u.test(name),
  );
  const sent = new Set<string>();
  for (const name of files)
    for (const [, method] of NodeFS.readFileSync(NodePath.join(dir, name), "utf8").matchAll(
      /"([a-z]+\.[a-z][a-zA-Z]+)"/gu,
    ))
      if (!/\.(md|csv|json|png|jpe?g|svg|txt|tsx?)$/u.test(method!)) sent.add(method!);
  expect(sent.has("passages.save")).toBe(true);
  expect([...sent].filter((method) => !exposedReviewMethods.has(method))).toEqual([]);
});

it("keeps the offline window off the network and the embedded one off last-open state", () => {
  for (const method of ["remote.hosts", "remote.fetch"]) {
    expect(reviewMethodAllowed(method, true)).toBe(false);
    expect(reviewMethodAllowed(method, false)).toBe(true);
  }
  expect(reviewMethodAllowed("projects.lastOpen", false)).toBe(false);
  expect(reviewMethodAllowed("projects.lastOpen", true)).toBe(true);
  expect(reviewMethodAllowed("passages.save", true)).toBe(true);
});
