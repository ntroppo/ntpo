import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { beforeEach, vi } from "vite-plus/test";

const { openExternalMock, dialogMock, writeTextMock } = vi.hoisted(() => ({
  openExternalMock: vi.fn(),
  dialogMock: vi.fn(),
  writeTextMock: vi.fn(),
}));

vi.mock("electron", () => ({
  dialog: { showMessageBox: dialogMock },
  shell: {
    openExternal: openExternalMock,
  },
  clipboard: {
    writeText: writeTextMock,
  },
}));

import * as ElectronShell from "./ElectronShell.ts";

describe("ElectronShell", () => {
  beforeEach(() => {
    openExternalMock.mockReset();
    dialogMock.mockReset();
    writeTextMock.mockReset();
  });

  it.effect("rejects non-web schemes, malformed links and credentials before prompting", () =>
    Effect.gen(function* () {
      const shell = yield* ElectronShell.ElectronShell;
      for (const link of [
        null,
        "",
        "/path",
        "://",
        "https://user:pass@example.test",
        "http://user@example.test",
        "https://:pw@example.test",
        "file:///tmp/file",
        "vscode://file/tmp/example",
        "cursor://file/tmp/example",
        "zed://ssh/example.test/tmp",
        "jetbrains://gateway/ssh/environment?h=host",
      ]) {
        assert.isFalse(yield* shell.openExternal(link));
      }
      assert.isEmpty(dialogMock.mock.calls);
      assert.isEmpty(openExternalMock.mock.calls);
    }).pipe(Effect.provide(ElectronShell.layer)),
  );

  it.effect("opens a mail draft only to the report address, without asking again", () =>
    Effect.gen(function* () {
      openExternalMock.mockResolvedValue(undefined);
      const shell = yield* ElectronShell.ElectronShell;
      const draft = "mailto:support@ntpo.dev?subject=Report&body=Line%201%0D%0ALine%202";
      assert.isTrue(yield* shell.openExternal(draft));
      for (const link of [
        "mailto:someone@example.test?subject=Report",
        "mailto:support@ntpo.dev,someone@example.test",
        "mailto:support@ntpo.dev?bcc=someone@example.test",
        "mailto:support@ntpo.dev?body=x&attach=/etc/passwd",
      ]) {
        assert.isFalse(yield* shell.openExternal(link));
      }
      assert.deepEqual(openExternalMock.mock.calls, [[draft]]);
      assert.isEmpty(dialogMock.mock.calls);
      openExternalMock.mockRejectedValueOnce(new Error("no mail app"));
      assert.isFalse(yield* shell.openExternal(draft));
    }).pipe(Effect.provide(ElectronShell.layer)),
  );

  it.effect("opens only the displayed URL after explicit confirmation", () =>
    Effect.gen(function* () {
      const shell = yield* ElectronShell.ElectronShell;
      for (const url of ["http://example.test/", "https://example.test/path?q=yes"]) {
        dialogMock.mockResolvedValueOnce({ response: 0 }).mockResolvedValueOnce({ response: 1 });
        openExternalMock.mockResolvedValueOnce(undefined);
        assert.isFalse(yield* shell.openExternal(url));
        assert.isTrue(yield* shell.openExternal(url));
      }
      assert.deepEqual(openExternalMock.mock.calls, [
        ["http://example.test/"],
        ["https://example.test/path?q=yes"],
      ]);
      for (const [options] of dialogMock.mock.calls) {
        assert.deepEqual(options.buttons, ["Cancel", "Open"]);
        assert.equal(options.defaultId, 0);
        assert.equal(options.cancelId, 0);
      }
      assert.deepEqual(
        dialogMock.mock.calls.map(([options]) => options.detail),
        [
          "http://example.test/",
          "http://example.test/",
          "https://example.test/path?q=yes",
          "https://example.test/path?q=yes",
        ],
      );
      dialogMock.mockRejectedValueOnce(new Error("dialog closed"));
      assert.isFalse(yield* shell.openExternal("https://example.test"));
      assert.lengthOf(openExternalMock.mock.calls, 2);
    }).pipe(Effect.provide(ElectronShell.layer)),
  );

  it.effect("does not open editor URLs that are not absolute local file links", () =>
    Effect.gen(function* () {
      openExternalMock.mockResolvedValue(undefined);

      const electronShell = yield* ElectronShell.ElectronShell;
      const results = yield* Effect.forEach(
        [
          "cursor://user@file/Users/me/repo/file.md",
          "cursor://:secret@file/Users/me/repo/file.md",
          "cursor://file:8080/Users/me/repo/file.md",
          "cursor://anysphere.cursor-deeplink/prompt?text=hi",
          "vscode://vscode.git/clone?url=https%3A%2F%2Fexample.com%2Frepo.git",
          "vscode://extension/example",
          "vscode://command/workbench.action.openSettings",
          "vscode:file/relative.md",
          "./relative.md",
          "cursor://file",
          "cursor://file/",
          "cursor:file/Users/me/repo/file.md",
          "foo://file/Users/me/repo/file.md",
          "zed://file/Users/me/repo/file.md",
          "jetbrains://file/Users/me/repo/file.md",
          "javascript:alert(1)",
          "data:text/html,hello",
        ],
        (url) => electronShell.openExternal(url),
      );

      assert.deepEqual(results, Array(17).fill(false));
      assert.equal(openExternalMock.mock.calls.length, 0);
    }).pipe(Effect.provide(ElectronShell.layer)),
  );

  it.effect("does not open editor URLs that mix up link shapes", () =>
    Effect.gen(function* () {
      openExternalMock.mockResolvedValue(undefined);

      const electronShell = yield* ElectronShell.ElectronShell;
      const results = yield* Effect.all([
        electronShell.openExternal("zed://extension/attacker"),
        electronShell.openExternal("vscode://ssh/example.com/home/user/project"),
        electronShell.openExternal("jetbrains://idea/navigate/reference?project=x&path=y"),
        electronShell.openExternal("jetbrains://gateway/ssh/environment?launchIde=true"),
        electronShell.openExternal("jetbrains://gateway/com.example.provider/connect?h=x"),
      ]);

      assert.deepEqual(results, [false, false, false, false, false]);
      assert.equal(openExternalMock.mock.calls.length, 0);
    }).pipe(Effect.provide(ElectronShell.layer)),
  );

  it.effect("does not open remote editor URLs with userinfo", () =>
    Effect.gen(function* () {
      openExternalMock.mockResolvedValue(undefined);

      const electronShell = yield* ElectronShell.ElectronShell;
      const results = yield* Effect.all([
        electronShell.openExternal(
          "vscode://user@vscode-remote/ssh-remote+example.com/home/user/project",
        ),
        electronShell.openExternal(
          "vscode://:secret@vscode-remote/ssh-remote+example.com/home/user/project",
        ),
        electronShell.openExternal("zed://ssh/user:secret@example.com/home/user/project"),
        electronShell.openExternal("jetbrains://user@gateway/ssh/environment?h=example.com"),
      ]);

      assert.deepEqual(results, [false, false, false, false]);
      assert.equal(openExternalMock.mock.calls.length, 0);
    }).pipe(Effect.provide(ElectronShell.layer)),
  );

  it.effect("does not open unsafe external URLs", () =>
    Effect.gen(function* () {
      const electronShell = yield* ElectronShell.ElectronShell;
      const result = yield* electronShell.openExternal("file:///etc/passwd");

      assert.equal(result, false);
      assert.equal(openExternalMock.mock.calls.length, 0);
    }).pipe(Effect.provide(ElectronShell.layer)),
  );

  it.effect("opens Input Monitoring in macOS System Settings", () =>
    Effect.gen(function* () {
      openExternalMock.mockResolvedValue(undefined);

      const electronShell = yield* ElectronShell.ElectronShell;
      dialogMock.mockResolvedValueOnce({ response: 0 }).mockResolvedValueOnce({ response: 1 });
      assert.isFalse(yield* electronShell.openSystemSettings("input-monitoring"));
      const result = yield* electronShell.openSystemSettings("input-monitoring");

      assert.equal(result, true);
      assert.deepEqual(openExternalMock.mock.calls, [
        ["x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent"],
      ]);
    }).pipe(Effect.provide(ElectronShell.layer)),
  );
});
