import { commandDisplayText } from "@ntpo/client-runtime/work-log/command-label";
import {
  toolGroupAction,
  workEntryCommandActions,
  workEntryDisplayIndicatesToolFailure,
} from "@ntpo/client-runtime/work-log/presentation";
import { formatDuration } from "@ntpo/shared/orchestrationTiming";
import { collectToolFilePaths } from "@ntpo/shared/toolActivity";
import * as DateTime from "effect/DateTime";

import type { WorkLogEntry } from "../../session-logic";

export type FriendlyWorkStepKind =
  | "think"
  | "command"
  | "test"
  | "read"
  | "list"
  | "edit"
  | "search"
  | "web"
  | "browser"
  | "tool"
  | "update";

export type FriendlyWorkStepStatus = "running" | "done" | "error" | "stopped";

export interface FriendlyWorkStep {
  readonly id: string;
  readonly kind: FriendlyWorkStepKind;
  readonly label: string;
  /** The command, file or query the step worked on, short enough for one line. */
  readonly target: string | null;
  readonly status: FriendlyWorkStepStatus;
  readonly durationLabel: string | null;
}

export interface FriendlyWorkSummary {
  /** What is happening now, for the live row. */
  readonly activeHeadline: string;
  /** Step count and elapsed time, for the folded row. */
  readonly summaryLabel: string;
  readonly steps: ReadonlyArray<FriendlyWorkStep>;
  readonly errorCount: number;
  readonly durationLabel: string | null;
}

interface StepCopy {
  readonly label: string;
  readonly active: string;
}

const KOREAN_COPY: Record<FriendlyWorkStepKind, StepCopy> = {
  think: { label: "생각 정리", active: "생각을 정리하고 있어요" },
  command: { label: "명령 실행", active: "명령을 실행하고 있어요" },
  test: { label: "테스트 실행", active: "테스트를 실행하고 있어요" },
  read: { label: "파일 확인", active: "파일을 확인하고 있어요" },
  list: { label: "폴더 확인", active: "폴더를 확인하고 있어요" },
  edit: { label: "코드 수정", active: "코드를 수정하고 있어요" },
  search: { label: "검색", active: "검색하고 있어요" },
  web: { label: "웹 검색", active: "웹에서 검색하고 있어요" },
  browser: { label: "브라우저 사용", active: "브라우저를 사용하고 있어요" },
  tool: { label: "도구 실행", active: "도구를 실행하고 있어요" },
  update: { label: "진행 소식", active: "작업을 이어가고 있어요" },
};

const ENGLISH_COPY: Record<FriendlyWorkStepKind, StepCopy> = {
  think: { label: "Think", active: "Thinking" },
  command: { label: "Run command", active: "Running a command" },
  test: { label: "Run tests", active: "Running tests" },
  read: { label: "Read file", active: "Reading a file" },
  list: { label: "List files", active: "Listing files" },
  edit: { label: "Edit code", active: "Editing code" },
  search: { label: "Search", active: "Searching" },
  web: { label: "Search the web", active: "Searching the web" },
  browser: { label: "Use browser", active: "Using the browser" },
  tool: { label: "Run tool", active: "Running a tool" },
  update: { label: "Update", active: "Working" },
};

/** `340ms`, `1.2s`, `12s` or `1m 4s`, the same units as the rest of the timeline. */
export function formatWorkDurationMs(ms: number): string {
  return formatDuration(ms);
}

const COMMAND_SCAN_LENGTH = 2_000;
const TARGET_MAX_LENGTH = 120;

const TEST_RUNNERS = new Set([
  "ava",
  "bats",
  "ctest",
  "jest",
  "mocha",
  "nosetests",
  "phpunit",
  "pytest",
  "rspec",
  "tox",
  "vitest",
]);
// Programs that run whatever follows them.
const COMMAND_PREFIXES = new Set(["command", "env", "exec", "nice", "sudo", "time", "timeout"]);
// Programs whose `test` subcommand or script runs tests.
const TASK_RUNNERS = new Set([
  "bun",
  "bunx",
  "cargo",
  "deno",
  "dotnet",
  "go",
  "gradle",
  "gradlew",
  "just",
  "make",
  "mix",
  "mvn",
  "npm",
  "npx",
  "playwright",
  "pnpm",
  "poetry",
  "python",
  "python3",
  "swift",
  "uv",
  "vp",
  "yarn",
]);
const TASK_RUNNER_VERBS = new Set(["dlx", "exec", "run", "x"]);

function segmentRunsTests(segment: string): boolean {
  let afterTaskRunner = false;
  for (const token of segment.trim().split(/\s+/u)) {
    const word = token.replace(/^["'(]+|["')]+$/gu, "");
    // Options, their numeric values and environment assignments say nothing about the program.
    if (word === "" || word.startsWith("-") || /^[\d.]+[smh]?$/u.test(word)) continue;
    if (/^[A-Za-z_]\w*=/u.test(word)) continue;
    const program = word.slice(Math.max(word.lastIndexOf("/"), word.lastIndexOf("\\")) + 1);
    if (TEST_RUNNERS.has(program)) return true;
    if (afterTaskRunner && /^tests?(?::|$)/u.test(word)) return true;
    if (TASK_RUNNERS.has(program)) afterTaskRunner = true;
    else if (!COMMAND_PREFIXES.has(program) && !(afterTaskRunner && TASK_RUNNER_VERBS.has(word)))
      return false;
  }
  return false;
}

function commandRunsTests(command: string): boolean {
  return commandDisplayText(command.slice(0, COMMAND_SCAN_LENGTH))
    .split(/&&|\|\||[;|\n]/u)
    .some(segmentRunsTests);
}

function stepKind(entry: WorkLogEntry): FriendlyWorkStepKind {
  if (entry.itemType === "reasoning") return "think";
  switch (toolGroupAction(entry)) {
    case "read":
      return "read";
    case "list":
      return "list";
    case "edit":
      return "edit";
    case "code-search":
      return "search";
    case "search":
      return "web";
    case "browser":
      return "browser";
    case "command":
      return entry.command && commandRunsTests(entry.command) ? "test" : "command";
    case "update":
      return "update";
    default:
      return entry.tone === "thinking" ? "think" : "tool";
  }
}

function oneLine(text: string | null | undefined): string | null {
  const line = text
    ?.trimStart()
    .slice(0, COMMAND_SCAN_LENGTH)
    .split(/[\r\n]/u, 1)[0]
    ?.trim()
    .replace(/\s+/gu, " ");
  if (!line) return null;
  if (line.length <= TARGET_MAX_LENGTH) return line;
  // A cut must not leave half a surrogate pair.
  return `${line.slice(0, TARGET_MAX_LENGTH - 1).replace(/[\uD800-\uDBFF]$/u, "")}…`;
}

/** The last two segments name a file without spelling out where the workspace lives. */
function shortPath(path: string): string {
  return path.trim().split(/[\\/]/u).filter(Boolean).slice(-2).join("/");
}

function pathsTarget(paths: ReadonlyArray<string>): string | null {
  const unique = [...new Set(paths.map(shortPath).filter(Boolean))];
  const first = oneLine(unique[0]);
  if (first === null) return null;
  return unique.length > 1 ? `${first} +${unique.length - 1}` : first;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function toolInput(entry: WorkLogEntry): Record<string, unknown> | undefined {
  const item = entry.structuredPayload;
  const data = asRecord(entry.toolData);
  return asRecord(item?.type === "dynamic_tool" ? item.input : data?.input) ?? data;
}

function searchTarget(entry: WorkLogEntry): string | null {
  const item = entry.structuredPayload;
  if (item?.type === "file_search" && item.pattern) return oneLine(item.pattern);
  if (item?.type === "web_search" && item.patterns?.[0]) return oneLine(item.patterns[0]);
  const queries = workEntryCommandActions(entry)?.flatMap((action) =>
    action.type === "search" && action.query ? [action.query] : [],
  );
  if (queries?.[0]) return oneLine(queries[0]);
  const input = toolInput(entry);
  for (const key of ["query", "pattern", "q", "glob"]) {
    const value = input?.[key];
    if (typeof value === "string" && value.trim()) return oneLine(value);
  }
  return null;
}

function fileTarget(entry: WorkLogEntry): string | null {
  if (entry.changedFiles?.length) return pathsTarget(entry.changedFiles);
  if (entry.viewedImagePath) return pathsTarget([entry.viewedImagePath]);
  const item = entry.structuredPayload;
  if (item?.type === "file_change") return pathsTarget([item.fileName]);
  const actionPaths = workEntryCommandActions(entry)?.flatMap((action) =>
    action.path ? [action.path] : [],
  );
  if (actionPaths?.length) return pathsTarget(actionPaths);
  return pathsTarget(collectToolFilePaths({ input: toolInput(entry) }));
}

function stepTarget(entry: WorkLogEntry, kind: FriendlyWorkStepKind): string | null {
  const command = entry.command ? oneLine(commandDisplayText(entry.command)) : null;
  switch (kind) {
    // A thought is prose, not something the step worked on.
    case "think":
      return null;
    case "command":
    case "test":
      return command ?? oneLine(entry.detail);
    case "read":
    case "list":
    case "edit":
      return fileTarget(entry) ?? command;
    case "search":
    case "web":
      return searchTarget(entry) ?? command;
    case "browser":
    case "tool":
    case "update":
      return oneLine(entry.toolTitle ?? entry.label);
  }
}

function stepStatus(entry: WorkLogEntry): FriendlyWorkStepStatus {
  if (entry.itemType === "error" || workEntryDisplayIndicatesToolFailure(entry)) return "error";
  switch (entry.toolLifecycleStatus) {
    case "inProgress":
      return "running";
    case "stopped":
    case "idle":
      return "stopped";
    default:
      return "done";
  }
}

interface TimeSpan {
  readonly start: number;
  readonly end: number;
}

function stepSpan(entry: WorkLogEntry): TimeSpan | null {
  const item = entry.structuredPayload ?? entry.projectedItem?.item;
  if (!item?.startedAt || !item.completedAt) return null;
  const start = DateTime.toEpochMillis(item.startedAt);
  const end = DateTime.toEpochMillis(item.completedAt);
  return end >= start ? { start, end } : null;
}

/**
 * Turns raw work entries into short steps a reader can follow. Elapsed time runs from the first
 * start to the last finish, so tools that ran in parallel are not counted twice.
 */
export function summarizeWorkSteps(
  entries: ReadonlyArray<WorkLogEntry>,
  ko: boolean,
): FriendlyWorkSummary {
  const copy = ko ? KOREAN_COPY : ENGLISH_COPY;
  let errorCount = 0;
  let elapsed: TimeSpan | null = null;
  const steps: FriendlyWorkStep[] = [];
  for (const entry of entries) {
    const kind = stepKind(entry);
    const status = stepStatus(entry);
    const span = stepSpan(entry);
    if (status === "error") errorCount += 1;
    if (span) {
      elapsed = elapsed
        ? { start: Math.min(elapsed.start, span.start), end: Math.max(elapsed.end, span.end) }
        : span;
    }
    steps.push({
      id: entry.id,
      kind,
      label: copy[kind].label,
      target: stepTarget(entry, kind),
      status,
      durationLabel: span ? formatWorkDurationMs(span.end - span.start) : null,
    });
  }

  const current = steps.findLast((step) => step.status === "running") ?? steps.at(-1);
  const durationLabel = elapsed ? formatWorkDurationMs(elapsed.end - elapsed.start) : null;
  const countLabel = ko
    ? `${steps.length}단계`
    : `${steps.length} ${steps.length === 1 ? "step" : "steps"}`;
  return {
    activeHeadline: current
      ? copy[current.kind].active
      : ko
        ? "작업을 준비하고 있어요"
        : "Getting ready",
    summaryLabel: [ko ? "작업 요약" : "Work summary", countLabel, durationLabel]
      .filter(Boolean)
      .join(" · "),
    steps,
    errorCount,
    durationLabel,
  };
}
