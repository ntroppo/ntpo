import { ResearchError } from "@ntpo/contracts";
import * as HostProcess from "@ntpo/shared/HostProcess";
import { gitForWindowsBashAsync, resolveSpawnCommand } from "@ntpo/shared/shell";
import { sshHostsRefusal } from "@ntpo/ssh/hostAccess";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { make as makeProcessRunner } from "../../processRunner.ts";
import type { StudyLocale } from "./studyCopy.ts";

export interface TransportTarget {
  readonly mode: "local" | "ssh";
  readonly sshHost: string | null;
  readonly sshPort: number | null;
  readonly sshConfigFile: string | null;
}

export type TransportResult =
  | { readonly ok: true; readonly stdout: string }
  | { readonly ok: false; readonly reason: string };

const HOST = /^[A-Za-z0-9][A-Za-z0-9._@:-]{0,199}$/u;
const CONFIG = /^\/[A-Za-z0-9._/-]{1,299}$/u;

export const sshArguments = (target: TransportTarget) => {
  if (!target.sshHost || !HOST.test(target.sshHost)) return null;
  if (target.sshConfigFile !== null && !CONFIG.test(target.sshConfigFile)) return null;
  return [
    ...(target.sshConfigFile ? ["-F", target.sshConfigFile] : []),
    "-o",
    "BatchMode=yes",
    "-o",
    "StrictHostKeyChecking=yes",
    "-o",
    "ClearAllForwardings=yes",
    "-o",
    "ForwardAgent=no",
    "-o",
    "ForwardX11=no",
    "-o",
    "PermitLocalCommand=no",
    "-o",
    "RequestTTY=no",
    "-o",
    "ConnectTimeout=5",
    "-o",
    "ServerAliveInterval=5",
    "-o",
    "ServerAliveCountMax=2",
    "-T",
    ...(target.sshPort ? ["-p", String(target.sshPort)] : []),
    "--",
    target.sshHost,
    "sh -s",
  ];
};

export const localStudyShell = Effect.fn("StudyTransport.localShell")(function* (
  locale: StudyLocale = "en",
) {
  if (!(yield* HostProcess.isWindows)) return { command: "/bin/sh", args: ["-s"] };
  // A bare bash.exe can launch WSL, which cannot use the desktop's native paths.
  const git = yield* resolveSpawnCommand("git", []);
  const bash = /^[A-Za-z]:[\\/]/u.test(git.command)
    ? yield* Effect.promise(() => gitForWindowsBashAsync(git.command))
    : undefined;
  if (!bash) {
    return yield* new ResearchError({
      reason: "invalid",
      message:
        locale === "ko"
          ? "로컬 연구를 실행하려면 Git for Windows(Git Bash)를 설치하고 PATH에 git.exe를 추가한 뒤 NTPO를 다시 시작해 주세요."
          : "To run a local study, install Git for Windows with Git Bash, add git.exe to PATH and restart NTPO.",
    });
  }
  return { command: bash, args: ["--noprofile", "--norc", "-s"], env: { BASH_ENV: "" } };
});

export const runOnTarget = Effect.fn("StudyTransport.run")(function* (
  target: TransportTarget,
  script: string,
) {
  const runner = yield* makeProcessRunner();
  if (target.mode === "ssh") {
    const refusal = yield* sshHostsRefusal;
    if (refusal) return { ok: false, reason: refusal } satisfies TransportResult;
  }
  const local = target.mode === "local" ? yield* localStudyShell().pipe(Effect.result) : undefined;
  if (local?._tag === "Failure")
    return { ok: false, reason: local.failure.message } satisfies TransportResult;
  const args = local ? local.success.args : sshArguments(target);
  if (!args) return { ok: false, reason: "SSH host is not configured." } satisfies TransportResult;
  const outcome = yield* runner
    .run({
      command: local?.success.command ?? "ssh",
      env: local?.success.env,
      args,
      stdin: script,
      timeout: "20 seconds",
      maxOutputBytes: 262144,
      outputMode: "truncate",
      timeoutBehavior: "timedOutResult",
    })
    .pipe(Effect.result);
  if (outcome._tag === "Failure")
    return {
      ok: false,
      reason: "Transport failed: " + outcome.failure._tag,
    } satisfies TransportResult;
  const output = outcome.success;
  if (output.timedOut)
    return { ok: false, reason: "Transport timed out." } satisfies TransportResult;
  if (output.code !== 0)
    return {
      ok: false,
      reason: ("Exit " + output.code + ": " + output.stderr.trim()).slice(0, 300),
    } satisfies TransportResult;
  return { ok: true, stdout: output.stdout } satisfies TransportResult;
});

export interface TargetPreflightTelemetry {
  readonly ok: boolean;
  readonly latencyMs: number;
  readonly hostname: string | null;
  readonly platform: string | null;
  readonly cpuCores: number | null;
  readonly ramBytes: number | null;
  readonly nodeVersion: string | null;
  readonly gitAvailable: boolean;
  readonly error: string | null;
}

const PREFLIGHT_SCRIPT =
  [
    'printf "host=%s\\n" "$(hostname 2>/dev/null || uname -n 2>/dev/null || echo "")"',
    'printf "platform=%s\\n" "$(uname -s 2>/dev/null || echo "")"',
    'cores=$(nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null || echo "")',
    'printf "cores=%s\\n" "$cores"',
    "ram=$(awk '/^MemTotal:/{print $2*1024; exit}' /proc/meminfo 2>/dev/null || sysctl -n hw.memsize 2>/dev/null || echo \"\")",
    'printf "ram=%s\\n" "$ram"',
    'nodev=$(node -v 2>/dev/null || echo "")',
    'printf "node=%s\\n" "$nodev"',
    "gitok=0",
    "command -v git >/dev/null 2>&1 && gitok=1",
    'printf "git=%s\\n" "$gitok"',
  ].join("\n") + "\n";

export const preflightTarget = Effect.fn("StudyTransport.preflight")(function* (
  target: TransportTarget,
) {
  const started = (yield* DateTime.now).epochMilliseconds;
  const result = yield* runOnTarget(target, PREFLIGHT_SCRIPT);
  const latencyMs = Math.max(0, (yield* DateTime.now).epochMilliseconds - started);
  if (!result.ok) {
    return {
      ok: false,
      latencyMs,
      hostname: null,
      platform: null,
      cpuCores: null,
      ramBytes: null,
      nodeVersion: null,
      gitAvailable: false,
      error: result.reason,
    };
  }
  const fields = new Map<string, string>();
  for (const line of result.stdout.split("\n")) {
    const idx = line.indexOf("=");
    if (idx > 0) fields.set(line.slice(0, idx).trim(), line.slice(idx + 1).trim());
  }
  const coresRaw = Number(fields.get("cores"));
  const ramRaw = Number(fields.get("ram"));
  return {
    ok: true,
    latencyMs,
    hostname: fields.get("host") || null,
    platform: fields.get("platform") || null,
    cpuCores: Number.isInteger(coresRaw) && coresRaw > 0 ? coresRaw : null,
    ramBytes: Number.isFinite(ramRaw) && ramRaw > 0 ? Math.floor(ramRaw) : null,
    nodeVersion: fields.get("node") || null,
    gitAvailable: fields.get("git") === "1",
    error: null,
  };
});
