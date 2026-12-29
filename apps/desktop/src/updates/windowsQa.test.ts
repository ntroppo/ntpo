// @effect-diagnostics nodeBuiltinImport:off - Check the digest of a real fixture with the same Node APIs as the updater.
import * as NodeAssert from "node:assert/strict";
import { assert, describe, it } from "@effect/vitest";
import {
  classifyGhFailure,
  ghCandidates,
  newerInstaller,
  qaRelease,
  renameWhenUnlocked,
  verifyInstaller,
} from "./windowsQa.ts";
import * as NodeCrypto from "node:crypto";
import * as NodeURL from "node:url";
import * as NodeFSP from "node:fs/promises";

const version = "0.1.4-preview.20261222.50930452132";
const hash = "ab".repeat(64);
const validRelease = {
  draft: false,
  prerelease: true,
  tag_name: "windows-qa-" + version,
  body: "Automated build\n\nsha512:" + hash,
  assets: [{ name: "NTPO-" + version + "-x64.exe" }],
};

describe("installed Windows QA updates", () => {
  it("selects the newest valid Windows QA prerelease and rejects drafts or malformed releases", () => {
    const olderVersion = "0.1.3-preview.20261220.50563161981";
    const olderRelease = {
      draft: false,
      prerelease: true,
      tag_name: "windows-qa-" + olderVersion,
      body: "sha512:" + "cd".repeat(64),
      assets: [{ name: "NTPO-" + olderVersion + "-x64.exe" }],
    };
    const picked = qaRelease([olderRelease, validRelease]);
    assert.equal(picked?.version, version);
    assert.equal(picked?.tag, "windows-qa-" + version);
    assert.equal(picked?.asset, "NTPO-" + version + "-x64.exe");
    assert.equal(picked?.sha512, Buffer.from(hash, "hex").toString("base64"));
    assert.isUndefined(newerInstaller(picked, version));
    assert.isUndefined(newerInstaller(picked, "0.1.4-preview.20261222.50930452133"));
    assert.equal(newerInstaller(picked, olderVersion)?.version, version);

    for (const change of [
      { draft: true },
      { prerelease: false },
      { tag_name: "v0.1.4" },
      { body: "missing checksum" },
      { assets: [] },
      {
        assets: [
          { name: "NTPO-" + version + "-x64.exe" },
          { name: "NTPO-" + version + "-x64.exe" },
        ],
      },
    ]) {
      assert.isUndefined(qaRelease([{ ...validRelease, ...change }]));
    }
  });
  it("rejects a different installer even when the filename matches", async () => {
    const path = NodeURL.fileURLToPath(import.meta.url);
    const digest = NodeCrypto.createHash("sha512")
      .update(await NodeFSP.readFile(path))
      .digest("base64");
    await verifyInstaller(path, digest);
    await NodeAssert.rejects(verifyInstaller(path, "bad"), /checksum/i);
  });

  it("finds gh on PATH before the machine and per-user installs, ignoring relative entries", () => {
    assert.deepEqual(
      ghCandidates({
        PATH: 'C:\\Windows;.;tools;"C:\\Program Files\\GitHub CLI"',
        ProgramFiles: "C:\\Program Files",
        LOCALAPPDATA: "C:\\Users\\qa\\AppData\\Local",
      }),
      [
        "C:\\Windows\\gh.exe",
        "C:\\Program Files\\GitHub CLI\\gh.exe",
        "C:\\Users\\qa\\AppData\\Local\\Programs\\GitHub CLI\\gh.exe",
      ],
    );
    assert.deepEqual(ghCandidates({}), []);
  });

  it("retries a rename the virus scanner still holds and gives up after five retries", async () => {
    const locked = (code: string) => Object.assign(new Error(code), { code });
    const waits: number[] = [];
    const wait = async (ms: number) => void waits.push(ms);
    let calls = 0;
    await renameWhenUnlocked("a", "b", {
      wait,
      rename: async () => {
        if (++calls < 3) throw locked(calls === 1 ? "EBUSY" : "EPERM");
      },
    });
    assert.equal(calls, 3);
    assert.deepEqual(waits, [100, 200]);

    calls = 0;
    await NodeAssert.rejects(
      renameWhenUnlocked("a", "b", {
        wait,
        rename: async () => {
          calls++;
          throw locked("EACCES");
        },
      }),
      /EACCES/,
    );
    assert.equal(calls, 6);

    calls = 0;
    await NodeAssert.rejects(
      renameWhenUnlocked("a", "b", {
        wait,
        rename: async () => {
          calls++;
          throw locked("ENOENT");
        },
      }),
      /ENOENT/,
    );
    assert.equal(calls, 1);
  });

  it("classifies offline and timeout gh failures as network errors without leaking stderr", () => {
    assert.equal(
      classifyGhFailure({ code: "ENOENT" }),
      "GitHub CLI is not installed. Install it from cli.github.com, then sign in.",
    );
    for (const error of [
      { code: 1, stderr: "error connecting to api.github.com\ncheck your internet connection" },
      { code: 1, stderr: "dial tcp: lookup api.github.com: no such host" },
      {
        code: 1,
        stderr: Buffer.from(
          "connectex: A socket operation was attempted to an unreachable network.",
        ),
      },
      { killed: true, stderr: "secret-should-not-leak" },
      { code: "ETIMEDOUT", stderr: "secret-should-not-leak" },
      { code: 1, stderr: "unexpected EOF" },
      { code: 1, stderr: "context deadline exceeded" },
    ]) {
      const message = classifyGhFailure(error);
      assert.equal(message, "Check your internet connection and try again.");
      assert.isFalse(message.includes("gh auth login"));
      assert.isFalse(message.includes("secret-should-not-leak"));
      assert.isFalse(message.includes("api.github.com"));
    }

    assert.equal(
      classifyGhFailure({ code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" }),
      "Could not read the GitHub release response.",
    );

    const authMessage = classifyGhFailure({ code: 1, stderr: "HTTP 401: Bad credentials" });
    assert.equal(
      authMessage,
      "Check GitHub CLI access to ntroppo/ntpo with gh auth login on github.com.",
    );
    assert.isFalse(authMessage.includes("Bad credentials"));
  });
});
