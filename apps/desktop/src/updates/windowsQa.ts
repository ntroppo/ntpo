// @effect-diagnostics nodeBuiltinImport:off - electron-updater calls this adapter outside the Effect runtime.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeTimersPromises from "node:timers/promises";
import * as NodeUtil from "node:util";

import { compareSemverVersions } from "@ntpo/shared/semver";

const repo = "ntroppo/ntpo";
const tagPattern =
  /^windows-qa-((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)-preview\.\d{8}\.[1-9]\d*)$/u;
const sha512Pattern = /^sha512:([a-f0-9]{128})$/mu;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

export interface QaInstaller {
  readonly version: string;
  readonly sha512: string;
  readonly tag: string;
  readonly asset: string;
}

export function qaRelease(response: unknown): QaInstaller | undefined {
  if (!Array.isArray(response)) return;
  let best: QaInstaller | undefined;
  for (const item of response) {
    const release = record(item);
    if (release.draft !== false || release.prerelease !== true) continue;
    const tag = typeof release.tag_name === "string" ? release.tag_name : "";
    const version = tagPattern.exec(tag)?.[1];
    if (!version) continue;
    const body = typeof release.body === "string" ? release.body : "";
    const hex = sha512Pattern.exec(body)?.[1];
    if (!hex) continue;
    const expectedAsset = "NTPO-" + version + "-x64.exe";
    const assets = Array.isArray(release.assets) ? release.assets.map(record) : [];
    const matching = assets.filter((asset) => asset.name === expectedAsset);
    if (matching.length !== 1) continue;
    const candidate: QaInstaller = {
      version,
      sha512: Buffer.from(hex, "hex").toString("base64"),
      tag,
      asset: expectedAsset,
    };
    if (!best || compareSemverVersions(candidate.version, best.version) > 0) {
      best = candidate;
    }
  }
  return best;
}

// Only absolute PATH entries and the standard install folders, never a gh.exe from a project directory.
export function ghCandidates(env: NodeJS.ProcessEnv = process.env): string[] {
  const dirs = [
    ...(env.PATH ?? "").split(";").map((dir) => dir.replaceAll('"', "").trim()),
    env.ProgramFiles && NodePath.win32.join(env.ProgramFiles, "GitHub CLI"),
    env.LOCALAPPDATA && NodePath.win32.join(env.LOCALAPPDATA, "Programs", "GitHub CLI"),
  ];
  const files = dirs
    .filter((dir): dir is string => !!dir && NodePath.win32.isAbsolute(dir))
    .map((dir) => NodePath.win32.join(dir, "gh.exe"));
  return [...new Set(files)];
}

const notInstalled = "GitHub CLI is not installed. Install it from cli.github.com, then sign in.";
const networkUnavailable = "Check your internet connection and try again.";
const authFailed = "Check GitHub CLI access to ntroppo/ntpo with gh auth login on github.com.";
const responseReadFailed = "Could not read the GitHub release response.";
const NETWORK_ERROR_CODES = new Set([
  "ETIMEDOUT",
  "ENOTFOUND",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "ECONNREFUSED",
  "ECONNRESET",
  "EAI_AGAIN",
]);
const NETWORK_STDERR_PATTERN =
  /error connecting to|no such host|dial tcp|connectex|unreachable network|unreachable host|network is unreachable|no route to host|could not resolve|connection refused|connection reset|timed out|i\/o timeout|tls handshake timeout|temporary failure in name resolution|wsarecv|wsasend|getaddrinfo|err_internet_disconnected|err_name_not_resolved|unexpected eof|http2: client connection lost|http2: response body closed|context deadline exceeded|client\.timeout exceeded|use of closed network connection|proxyconnect/iu;

export function classifyGhFailure(error: {
  readonly code?: string | number | undefined;
  readonly killed?: boolean | undefined;
  readonly stderr?: string | Buffer | undefined;
}): string {
  if (error.code === "ENOENT") return notInstalled;
  if (error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return responseReadFailed;
  if (
    error.killed === true ||
    (typeof error.code === "string" && NETWORK_ERROR_CODES.has(error.code))
  ) {
    return networkUnavailable;
  }
  const stderrText =
    typeof error.stderr === "string"
      ? error.stderr
      : Buffer.isBuffer(error.stderr)
        ? error.stderr.toString("utf8")
        : "";
  if (NETWORK_STDERR_PATTERN.test(stderrText)) return networkUnavailable;
  return authFailed;
}

// Never ask the renderer for credentials or put them in the package, URLs or logs.
async function gh(args: string[], download = false) {
  const file = ghCandidates().find((candidate) =>
    NodeFS.statSync(candidate, { throwIfNoEntry: false })?.isFile(),
  );
  if (!file) throw new Error(notInstalled);
  const result = await NodeUtil.promisify(NodeChildProcess.execFile)(file, args, {
    cwd: NodePath.win32.dirname(file),
    windowsHide: true,
    timeout: download ? 1800000 : 35000,
    maxBuffer: 16 * 1024 * 1024,
    env: {
      ...process.env,
      GH_HOST: "github.com",
      GH_PROMPT_DISABLED: "1",
      GH_NO_UPDATE_NOTIFIER: "1",
      GH_DEBUG: "",
    },
  }).then(
    ({ stdout }) => ({ stdout }),
    // Inspect stderr only to classify the failure; gh's own output stays out of messages and logs.
    (
      error: NodeJS.ErrnoException & {
        readonly killed?: boolean | undefined;
        readonly stderr?: string | Buffer | undefined;
      },
    ) => ({
      code: error.code,
      killed: error.killed,
      stderr: error.stderr,
    }),
  );
  if ("stdout" in result) return result.stdout;
  throw new Error(classifyGhFailure(result));
}

const lockCodes = new Set(["EPERM", "EBUSY", "EACCES"]);

// Windows Defender holds a freshly downloaded executable open while it scans it.
export async function renameWhenUnlocked(
  from: string,
  to: string,
  { rename = NodeFSP.rename, wait = (ms: number) => NodeTimersPromises.setTimeout(ms) } = {},
) {
  for (let retry = 0; ; retry++) {
    try {
      return await rename(from, to);
    } catch (error) {
      if (retry >= 5 || !lockCodes.has((error as NodeJS.ErrnoException).code ?? "")) throw error;
      await wait(100 * 2 ** retry);
    }
  }
}

export function newerInstaller(update: QaInstaller | undefined, current: string) {
  return update && compareSemverVersions(update.version, current) > 0 ? update : undefined;
}
export async function latestQaInstaller(current: string) {
  const response: unknown = JSON.parse(
    await gh(["api", "--hostname", "github.com", "repos/" + repo + "/releases?per_page=50"]),
  );
  const release = qaRelease(response);
  if (!release) throw new Error("No verified Windows QA release found.");
  return newerInstaller(release, current);
}

export async function verifyInstaller(path: string, expected: string) {
  const stat = await NodeFSP.lstat(path);
  if (!stat.isFile()) throw new Error("Missing QA installer.");
  const hash = NodeCrypto.createHash("sha512");
  for await (const chunk of NodeFS.createReadStream(path)) hash.update(chunk);
  if (hash.digest("base64") !== expected)
    throw new Error("Windows QA installer checksum mismatch.");
}
export async function downloadQaInstaller(update: QaInstaller, path: string) {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodePath.dirname(path), "qa-"));
  try {
    await gh(
      [
        "release",
        "download",
        update.tag,
        "--repo",
        "github.com/" + repo,
        "--pattern",
        update.asset,
        "--dir",
        dir,
      ],
      true,
    );
    const file = NodePath.join(dir, update.asset);
    await verifyInstaller(file, update.sha512);
    await renameWhenUnlocked(file, path);
  } finally {
    await NodeFSP.rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
