export type ExperimentVerdict = "success" | "failure" | "hold";

export interface ExperimentMemoryEntry {
  readonly id: string;
  readonly projectKey: string;
  readonly verdict: ExperimentVerdict;
  /** Only meaningful on a failure. */
  readonly doNotRetry: boolean;
  readonly title: string;
  readonly hypothesis?: string;
  readonly change?: string;
  readonly result?: string;
  readonly lesson?: string;
  readonly serverLabel?: string;
  /** ISO 8601, in UTC. */
  readonly createdAt: string;
  readonly threadId?: string;
}

export type ExperimentMemoryDraft = Pick<
  ExperimentMemoryEntry,
  "title" | "verdict" | "doNotRetry" | "result" | "lesson"
>;

export const EXPERIMENT_MEMORY_REPO_PATH = ".ntpo/experiment-memory.md";

/** The longest result a draft keeps. */
export const DRAFT_RESULT_MAX_CHARS = 240;

const DEFAULT_MAX_ITEMS = 6;
const DEFAULT_MAX_CHARS = 1200;

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

function clip(text: string, max: number): string {
  const characters = Array.from(text);
  if (characters.length <= max) return text;
  return `${characters
    .slice(0, max - 1)
    .join("")
    .trimEnd()}…`;
}

/** Entries saved at the same instant keep their given order. */
export function newestFirst(
  entries: ReadonlyArray<ExperimentMemoryEntry>,
): ReadonlyArray<ExperimentMemoryEntry> {
  return entries.toSorted((a, b) =>
    a.createdAt === b.createdAt ? 0 : a.createdAt < b.createdAt ? 1 : -1,
  );
}

const MARKDOWN_SECTIONS: ReadonlyArray<{
  readonly verdict: ExperimentVerdict;
  readonly heading: string;
}> = [
  { verdict: "failure", heading: "실패 기록 · 재시도 금지" },
  { verdict: "success", heading: "채택된 성공" },
  { verdict: "hold", heading: "보류 · 추가 확인" },
];

function markdownEntry(entry: ExperimentMemoryEntry): string {
  const title = oneLine(entry.title).replace(/[\\*]/g, "\\$&");
  const fields: ReadonlyArray<readonly [string, string | undefined]> = [
    ["가설", entry.hypothesis],
    ["변경", entry.change],
    ["결과", entry.result],
    ["메모", entry.lesson],
    ["서버", entry.serverLabel],
    ["시각", entry.createdAt.replace(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}).*Z$/, "$1 $2 UTC")],
  ];
  return [
    `- **${title}**${entry.verdict === "failure" && entry.doNotRetry ? " (재시도 금지)" : ""}`,
    ...fields.flatMap(([label, value]) => {
      const text = oneLine(value ?? "");
      return text ? [`  - ${label}: ${text}`] : [];
    }),
  ].join("\n");
}

interface ExperimentMemoryMarker {
  readonly projectId: string;
  readonly sha256: string;
}

export async function computeExperimentMemoryContentHash(body: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function appendExperimentMemoryMarker(body: string, marker: ExperimentMemoryMarker): string {
  if (!marker.projectId.trim() || !/^[\da-f]{64}$/i.test(marker.sha256)) {
    throw new Error("Invalid experiment log marker.");
  }
  const project = encodeURIComponent(marker.projectId).replaceAll("--", "%2D%2D");
  return `${body}<!-- ntpo-experiment-log project=${project} sha256=${marker.sha256} -->\n`;
}

export function parseExperimentMemoryMarker(markdown: string): ExperimentMemoryMarker | null {
  const match =
    /(?:^|\n)<!-- ntpo-experiment-log project=([\w.!~*'()%-]+) sha256=([a-fA-F0-9]{64}) -->\n?$/.exec(
      markdown,
    );
  if (!match?.[1] || !match[2]) return null;
  try {
    const projectId = decodeURIComponent(match[1]);
    return projectId.trim() ? { projectId, sha256: match[2].toLowerCase() } : null;
  } catch {
    return null;
  }
}

/** Renders every entry given, so pass one project's entries. */
export function formatExperimentMemoryMarkdown(
  entries: ReadonlyArray<ExperimentMemoryEntry>,
  projectName?: string,
  marker?: ExperimentMemoryMarker,
): string {
  const name = oneLine(projectName ?? "");
  const sorted = newestFirst(entries);
  const sections = MARKDOWN_SECTIONS.flatMap(({ verdict, heading }) => {
    const rows = sorted.filter((entry) => entry.verdict === verdict);
    return rows.length === 0 ? [] : [`## ${heading}`, rows.map(markdownEntry).join("\n\n")];
  });
  const blocks = [
    name ? `# 실험 메모리 · ${name}` : "# 실험 메모리",
    "ntpo에 저장한 실험 기록으로 만든 파일이에요. 직접 고친 내용은 다음에 저장할 때 덮어써요.",
    ...(sections.length === 0 ? ["아직 저장한 실험이 없어요."] : sections),
  ];
  const body = `${blocks.join("\n\n")}\n`;
  return marker ? appendExperimentMemoryMarker(body, marker) : body;
}

const VERDICT_LABELS = {
  success: { ko: "성공", en: "Success" },
  failure: { ko: "실패", en: "Failure" },
  hold: { ko: "보류", en: "On hold" },
} as const;

// Commands and server names stay out: a prompt leaves the computer when sent.
function promptBullet(entry: ExperimentMemoryEntry, ko: boolean): string {
  const verdict = VERDICT_LABELS[entry.verdict][ko ? "ko" : "en"];
  const avoid =
    entry.verdict === "failure" && entry.doNotRetry
      ? ko
        ? " · 재시도 금지"
        : " · do not retry"
      : "";
  const fields: ReadonlyArray<readonly [string, string | undefined]> = [
    [ko ? "가설" : "Hypothesis", entry.hypothesis],
    [ko ? "변경" : "Change", entry.change],
    [ko ? "결과" : "Result", entry.result],
    [ko ? "메모" : "Note", entry.lesson],
  ];
  return [
    `- [${verdict}${avoid}] ${clip(oneLine(entry.title), 80)}`,
    ...fields.flatMap(([label, value]) => {
      const text = clip(oneLine(value ?? ""), 200);
      return text ? [`${label}: ${text}`] : [];
    }),
  ].join(" / ");
}

function contextTier(entry: ExperimentMemoryEntry): number {
  if (entry.verdict === "failure") return entry.doNotRetry ? 0 : 1;
  return entry.verdict === "success" ? 2 : 3;
}

/**
 * The lessons worth prompt space, most important first. `maxChars` counts the
 * prompt bullets, and an entry that does not fit gives way to the next one.
 */
export function selectContextLessons(
  entries: ReadonlyArray<ExperimentMemoryEntry>,
  options: { readonly maxItems?: number; readonly maxChars?: number } = {},
): ReadonlyArray<ExperimentMemoryEntry> {
  const { maxItems = DEFAULT_MAX_ITEMS, maxChars = DEFAULT_MAX_CHARS } = options;
  const selected: ExperimentMemoryEntry[] = [];
  let used = 0;
  for (const entry of newestFirst(entries).toSorted((a, b) => contextTier(a) - contextTier(b))) {
    if (selected.length >= maxItems) break;
    // English labels are the longer ones, so either language stays within the cap.
    const size = promptBullet(entry, false).length + 1;
    if (used + size > maxChars) continue;
    selected.push(entry);
    used += size;
  }
  return selected;
}

/** Selects and orders the entries itself, so any list is safe to pass. */
export function formatExperimentMemoryPromptBlock(
  entries: ReadonlyArray<ExperimentMemoryEntry>,
  ko: boolean,
): string {
  const lessons = selectContextLessons(entries);
  if (lessons.length === 0) return "";
  return [
    ko
      ? "이전 실험 기록이에요. 재시도 금지로 표시한 방법은 다시 제안하지 말아 주세요."
      : "Previous experiment records. Do not propose approaches marked do not retry.",
    ...lessons.map((entry) => promptBullet(entry, ko)),
  ].join("\n");
}

// "0 errors", "오류 없이", "error rate" and a metric such as "error 0.5 → 0.2" report no failure.
const NOT_A_FAILURE = [
  /\b(?:no|without|zero|0)\s+(?:\w+\s+)?(?:errors?|failures?|crash(?:es)?|oom)\b/gi,
  /(?:오류|에러|실패|크래시|OOM)[가이는은도]?\s*(?:없|0\s*[건개회번])/gi,
  /(?:오류|에러|실패)\s?[율률]/g,
  /\b(?:error|failure)[ _-]rates?\b/gi,
  /(?:\b(?:errors?|failures?)|오류|에러|실패)\s+[+-]?\$?(?:\d+\.\d|\S+\s+→)/gi,
  /\b(?:standard|squared|absolute|percentage|test|validation) errors?\b/gi,
];
const NOT_A_SUCCESS = [
  /\b(?:not?|without)\s+(?:\w+\s+)?improve(?:d|ments?)?\b/gi,
  /(?:향상|개선|단축|감소)(?:되지|하지|이|은|는)?\s*(?:않|못|없)/g,
];
const FAILURE =
  /\boom\b|out ?of ?memory|\berrors?\b|\bfail(?:ed|s|ures?)?\b|\bcrash(?:ed|es)?\b|실패|오류|에러|크래시|메모리 부족|성공하지 못/i;
const SUCCESS = /\bimprove(?:d|s|ments?)\b|\bbest\b|\bsucce(?:ss|eded)\b|단축|감소|성공|향상|개선/i;
// Source code mentions `error` freely, so a code block counts only when it shows a real crash.
const CRASH_LOG = /\boom\b|out ?of ?memory|traceback \(most recent|segmentation fault/i;

const without = (text: string, patterns: ReadonlyArray<RegExp>) =>
  patterns.reduce((rest, pattern) => rest.replace(pattern, " "), text);

function guessVerdict(prose: string, code: string): ExperimentVerdict {
  if (FAILURE.test(without(prose, NOT_A_FAILURE))) return "failure";
  if (SUCCESS.test(without(prose, NOT_A_SUCCESS))) return "success";
  return CRASH_LOG.test(code) ? "failure" : "hold";
}

interface ProseLine {
  readonly text: string;
  readonly heading: boolean;
}

function splitMessage(markdown: string) {
  const prose: ProseLine[] = [];
  const code: string[] = [];
  let inCode = false;
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^(?:```|~~~)/.test(line)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      code.push(line);
      continue;
    }
    if (line.startsWith("|")) continue;
    const text = oneLine(
      line
        .replace(/^(?:>\s*)+/, "")
        .replace(/^(?:#{1,6}|[-*+]|\d+[.)])\s+/, "")
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/\*\*|__|`/g, ""),
    );
    if (/[\p{L}\p{N}]/u.test(text)) prose.push({ text, heading: /^#{1,6}\s/.test(line) });
  }
  return { prose, code };
}

const RESULT_LABEL = "(?:실험\\s*)?결과|results?";
const LESSON_LABEL =
  "메모|교훈|배운\\s*점|결론|notes?|lessons?(?:\\s+learned)?|takeaways?|conclusions?";
const GENERIC_LINE = new RegExp(
  `^(?:${RESULT_LABEL}|${LESSON_LABEL}|요약|정리|summary|overview)\\s*[:：]?$`,
  "i",
);

/** Reads `Label: text`, or the line under a line that is only the label. */
function labelled(prose: ReadonlyArray<ProseLine>, label: string): string | undefined {
  const inline = new RegExp(`^(?:${label})\\s*[:：]\\s*(.+)$`, "i");
  const alone = new RegExp(`^(?:${label})\\s*[:：]?$`, "i");
  for (const [index, line] of prose.entries()) {
    const value = inline.exec(line.text)?.[1];
    if (value) return value;
    const next = prose[index + 1];
    if (alone.test(line.text) && next && !next.heading) return next.text;
  }
  return undefined;
}

/** A first guess for the person to edit. Null when the message has nothing to save. */
export function extractMemoryDraftFromMessage(markdownText: string): ExperimentMemoryDraft | null {
  const { prose, code } = splitMessage(markdownText);
  const named = prose.filter((line) => !GENERIC_LINE.test(line.text));
  const title =
    (named.find((line) => line.heading) ?? named[0])?.text ?? code.map(oneLine).find(Boolean);
  if (!title) return null;

  const lesson = labelled(prose, LESSON_LABEL);
  const body = named.filter(
    (line) => !line.heading && line.text !== title && !(lesson && line.text.endsWith(lesson)),
  );
  const result =
    labelled(prose, RESULT_LABEL) ?? (body.find((line) => /\d/.test(line.text)) ?? body[0])?.text;
  const verdict = guessVerdict(prose.map((line) => line.text).join("\n"), code.join("\n"));
  return {
    title: clip(title, 80),
    verdict,
    doNotRetry: verdict === "failure",
    ...(result ? { result: clip(result, DRAFT_RESULT_MAX_CHARS) } : {}),
    ...(lesson ? { lesson: clip(lesson, 240) } : {}),
  };
}
