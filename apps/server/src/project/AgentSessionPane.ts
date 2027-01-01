import type { AgentSessionPane } from "@ntpo/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import type * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import type * as ProcessRunner from "../processRunner.ts";

/** The agent process a tmux pane runs. */
export interface PaneAgent {
  readonly provider: AgentSessionPane["provider"];
  readonly pid: number;
  readonly startedAtMs: number;
}

interface ProcessRow {
  readonly pid: number;
  readonly parent: number;
  readonly elapsedMs: number;
  readonly args: string;
}

const PROCESS_LINE = /^\s*(\d+)\s+(\d+)\s+(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)\s+(.*)$/u;
const RUNTIMES = new Set(["node", "bun", "deno"]);

function parseProcesses(stdout: string): ReadonlyArray<ProcessRow> {
  return stdout.split("\n").flatMap((line) => {
    const match = PROCESS_LINE.exec(line);
    if (match === null) return [];
    const [, pid, parent, days = 0, hours = 0, minutes, seconds, args = ""] = match;
    const elapsedSeconds =
      ((Number(days) * 24 + Number(hours)) * 60 + Number(minutes)) * 60 + Number(seconds);
    return [{ pid: Number(pid), parent: Number(parent), elapsedMs: elapsedSeconds * 1000, args }];
  });
}

const baseName = (word: string | undefined) => word?.split("/").at(-1)?.toLowerCase() ?? "";

function runsAgent(args: string, provider: PaneAgent["provider"]): boolean {
  const words = args.trim().split(/\s+/u);
  const program = RUNTIMES.has(baseName(words[0])) ? words[1] : words[0];
  if (provider === "codex") return baseName(program) === "codex" && !words.includes("app-server");
  return baseName(program) === "claude" || /\/claude\/versions\//u.test(program ?? "");
}

/** The first process of `provider` at or below `root`, nearest to it first. */
function findAgentProcess(
  rows: ReadonlyArray<ProcessRow>,
  root: number,
  provider: PaneAgent["provider"],
): ProcessRow | null {
  const children = Map.groupBy(rows, (row) => row.parent);
  const seen = new Set<number>();
  let level = rows.filter((row) => row.pid === root);
  while (level.length > 0) {
    const found = level.find((row) => runsAgent(row.args, provider));
    if (found !== undefined) return found;
    for (const row of level) seen.add(row.pid);
    level = level.flatMap((row) => children.get(row.pid) ?? []).filter((row) => !seen.has(row.pid));
  }
  return null;
}

/** Finds null when the pane is gone, belongs to another tmux server, or runs no such agent. */
export const makeFindPaneAgent = (processRunner: ProcessRunner.ProcessRunner["Service"]) =>
  Effect.fn("AgentSessionPane.findPaneAgent")(
    function* (pane: AgentSessionPane) {
      const tmux = yield* processRunner.run({
        command: "tmux",
        args: ["display-message", "-p", "-t", pane.paneId, "#{pid}|#{pane_pid}"],
        timeout: "5 seconds",
      });
      const [tmuxPid, panePid] = tmux.stdout.trim().split("|").map(Number);
      if (tmuxPid !== pane.tmuxPid || panePid === undefined) return null;
      const processes = yield* processRunner.run({
        command: "ps",
        args: ["-A", "-o", "pid=", "-o", "ppid=", "-o", "etime=", "-o", "args="],
        timeout: "5 seconds",
        maxOutputBytes: 8 * 1024 * 1024,
        outputMode: "truncate",
      });
      const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
      const agent = findAgentProcess(parseProcesses(processes.stdout), panePid, pane.provider);
      if (agent === null) return null;
      return {
        provider: pane.provider,
        pid: agent.pid,
        startedAtMs: nowMs - agent.elapsedMs,
      } satisfies PaneAgent;
    },
    Effect.catch((cause) =>
      Effect.logWarning("Could not inspect a tmux pane's agent", { cause }).pipe(Effect.as(null)),
    ),
  );

// Claude Code records the conversation each running process has open.
const decodeClaudeProcess = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ pid: Schema.Number, sessionId: Schema.String })),
);

// `ps` reports whole seconds, and a network home can stamp files by a slightly different clock.
const START_TOLERANCE_MS = 5_000;

/** Keeps the conversations `agent` can have open. Codex names none, so its recent ones all stay. */
export const selectPaneTranscripts = Effect.fn("AgentSessionPane.selectPaneTranscripts")(function* <
  T extends {
    readonly candidate: { readonly source: string; readonly homePath: string };
    readonly transcript: { readonly filePath: string; readonly mtimeMs: number };
  },
>(
  agent: PaneAgent,
  transcripts: ReadonlyArray<T>,
  services: { readonly fileSystem: FileSystem.FileSystem; readonly path: Path.Path },
) {
  const { fileSystem, path } = services;
  const own = transcripts.filter(({ candidate }) => candidate.source === agent.provider);
  if (agent.provider === "claudeAgent") {
    for (const homePath of new Set(own.map(({ candidate }) => candidate.homePath))) {
      const open = yield* fileSystem
        .readFileString(path.join(homePath, "sessions", `${agent.pid}.json`))
        .pipe(Effect.map(decodeClaudeProcess), Effect.orElseSucceed(Option.none));
      if (Option.isNone(open) || open.value.pid !== agent.pid) continue;
      const fileName = `${open.value.sessionId}.jsonl`;
      return own.filter(
        ({ candidate, transcript }) =>
          candidate.homePath === homePath && path.basename(transcript.filePath) === fileName,
      );
    }
  }
  return own.filter(
    ({ transcript }) => transcript.mtimeMs >= agent.startedAtMs - START_TOLERANCE_MS,
  );
});
