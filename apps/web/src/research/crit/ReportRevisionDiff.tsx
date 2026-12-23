import type {
  ProjectId,
  ResearchReportDocument,
  ResearchReportId,
  ResearchReview,
} from "@ntpo/contracts";
import { useState } from "react";
import { LoadingText } from "~/components/micro/loading";
import { Button } from "~/components/ui/button";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { useResearchResource } from "../context";
import { useResearchLocale, useResearchText } from "../i18n";
import { ResearchFailureNotice } from "../ui";

export interface DiffLine {
  readonly id: string;
  readonly kind: "same" | "add" | "del";
  readonly text: string;
}

export type CollapsedDiffItem =
  | DiffLine
  | { readonly id: string; readonly kind: "skip"; readonly count: number };

/** Collapses long unchanged stretches while preserving ±context lines around every edit. */
export function collapseUnchangedLines(
  lines: ReadonlyArray<DiffLine>,
  context = 3,
): ReadonlyArray<CollapsedDiffItem> {
  const hasChange = lines.some((l) => l.kind !== "same");
  if (!hasChange) return lines;
  const keep = new Uint8Array(lines.length);
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]?.kind !== "same") {
      const start = Math.max(0, i - context);
      const end = Math.min(lines.length - 1, i + context);
      for (let j = start; j <= end; j++) keep[j] = 1;
    }
  }
  const out: CollapsedDiffItem[] = [];
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    if (!line || keep[i] === 1) {
      if (line) out.push(line);
      i++;
      continue;
    }
    let j = i;
    while (j < lines.length && keep[j] === 0) j++;
    const runLen = j - i;
    if (runLen <= 2) {
      for (let k = i; k < j; k++) {
        const entry = lines[k];
        if (entry) out.push(entry);
      }
    } else {
      out.push({ id: `skip-${i}`, kind: "skip", count: runLen });
    }
    i = j;
  }
  return out;
}

/** Collects up to 4 deduplicated Markdown heading titles that contain edits. */
export function extractChangedSections(
  lines: ReadonlyArray<DiffLine>,
  limit = 4,
): ReadonlyArray<string> {
  const seen = new Set<string>();
  const sections: string[] = [];
  let heading: string | null = null;
  let fenced = false;
  for (const line of lines) {
    if (line.kind !== "del" && /^ {0,3}(?:`{3}|~{3})/u.test(line.text)) fenced = !fenced;
    // A "# comment" inside a code block is not a section.
    const match = !fenced && /^ {0,3}#{1,6}[ \t]+(.+?)[ \t]*$/u.exec(line.text);
    if (match && match[1] && line.kind !== "del") {
      const clean = match[1].trim();
      heading = clean.length > 48 ? `${clean.slice(0, 47)}…` : clean;
    }
    if (line.kind !== "same" && heading && !seen.has(heading)) {
      seen.add(heading);
      sections.push(heading);
      if (sections.length >= limit) break;
    }
  }
  return sections;
}

/** Compares only what differs between the shared start and end, so long reports stay in budget. */
export function diffLines(beforeText: string, afterText: string): ReadonlyArray<DiffLine> {
  const before = beforeText.split(/\r?\n/);
  const after = afterText.split(/\r?\n/);
  const shortest = Math.min(before.length, after.length);
  let head = 0;
  while (head < shortest && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < shortest - head && before.at(-1 - tail) === after.at(-1 - tail)) tail++;
  const edge = (id: string, texts: ReadonlyArray<string>) =>
    texts.map((text, idx): DiffLine => ({ id: `${id}-${idx}`, kind: "same", text }));
  return [
    ...edge("h", before.slice(0, head)),
    ...diffMiddle(before.slice(head, before.length - tail), after.slice(head, after.length - tail)),
    ...edge("t", before.slice(before.length - tail)),
  ];
}

function diffMiddle(a: ReadonlyArray<string>, b: ReadonlyArray<string>): ReadonlyArray<DiffLine> {
  if (a.length * b.length > 250_000) {
    return [
      ...a.map((text, idx): DiffLine => ({ id: `d-${idx}`, kind: "del", text })),
      ...b.map((text, idx): DiffLine => ({ id: `a-${idx}`, kind: "add", text })),
    ];
  }
  const m = a.length;
  const n = b.length;
  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    const row = dp[i];
    const next = dp[i + 1];
    if (!row || !next) continue;
    for (let j = n - 1; j >= 0; j--) {
      row[j] = a[i] === b[j] ? (next[j + 1] ?? 0) + 1 : Math.max(next[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    const left = a[i] ?? "";
    const right = b[j] ?? "";
    if (left === right) {
      out.push({ id: `s-${i}-${j}`, kind: "same", text: left });
      i++;
      j++;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      out.push({ id: `d-${i}`, kind: "del", text: left });
      i++;
    } else {
      out.push({ id: `a-${j}`, kind: "add", text: right });
      j++;
    }
  }
  while (i < m) {
    out.push({ id: `d-${i}`, kind: "del", text: a[i] ?? "" });
    i++;
  }
  while (j < n) {
    out.push({ id: `a-${j}`, kind: "add", text: b[j] ?? "" });
    j++;
  }
  return out;
}

export function ReportRevisionDiff(props: {
  readonly projectId: ProjectId;
  readonly reportId: ResearchReportId;
  readonly review: ResearchReview;
  readonly defaultRightVersion: number;
}) {
  const ko = useResearchLocale() === "ko";
  const text = useResearchText();
  const seen = new Set<number>();
  const versions: Array<{ round: number; version: number; label: string }> = [];
  for (const r of props.review.rounds) {
    if (seen.has(r.version)) continue;
    seen.add(r.version);
    versions.push({
      round: r.round,
      version: r.version,
      label: `${r.label} (${text.versionLabel(r.version)})`,
    });
  }
  versions.sort((a, b) => a.version - b.version);

  const defaultRight =
    versions.find((v) => v.version === props.defaultRightVersion)?.version ??
    versions.at(-1)?.version ??
    1;
  const defaultLeft =
    versions.filter((v) => v.version < defaultRight).at(-1)?.version ?? versions[0]?.version ?? 1;

  const [leftVersion, setLeftVersion] = useState(defaultLeft);
  const [rightVersion, setRightVersion] = useState(defaultRight);
  const [changesOnly, setChangesOnly] = useState(true);

  const leftDoc = useResearchResource<ResearchReportDocument>(
    `diff:${props.reportId}:${leftVersion}`,
    (calls) => calls.reportRead({ reportId: props.reportId, version: leftVersion }),
  );
  const rightDoc = useResearchResource<ResearchReportDocument>(
    `diff:${props.reportId}:${rightVersion}`,
    (calls) => calls.reportRead({ reportId: props.reportId, version: rightVersion }),
  );

  const lines =
    leftDoc.value && rightDoc.value
      ? diffLines(leftDoc.value.markdown, rightDoc.value.markdown)
      : [];
  const added = lines.filter((l) => l.kind === "add").length;
  const removed = lines.filter((l) => l.kind === "del").length;
  const collapsed = collapseUnchangedLines(lines, 3);
  const hasSkips = collapsed.some((item) => item.kind === "skip");
  const changedSections = added > 0 || removed > 0 ? extractChangedSections(lines) : [];
  const displayLines: ReadonlyArray<CollapsedDiffItem> =
    changesOnly && hasSkips ? collapsed : lines;

  return (
    <section
      aria-label={ko ? "보고서 버전 비교" : "Revision diff"}
      className="space-y-3 rounded-md border bg-background/60 p-3 text-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-foreground">{ko ? "비교 기준" : "Base"}</span>
        <ChoiceSelect
          aria-label={ko ? "비교 기준 선택" : "Select base version"}
          value={String(leftVersion)}
          options={versions.map((v) => ({ value: String(v.version), label: v.label }))}
          onValueChange={(v) => setLeftVersion(Number(v))}
        />
        <span className="text-muted-foreground">→</span>
        <span className="font-medium text-foreground">{ko ? "비교 버전" : "Compare"}</span>
        <ChoiceSelect
          aria-label={ko ? "비교 버전 선택" : "Select comparison version"}
          value={String(rightVersion)}
          options={versions.map((v) => ({ value: String(v.version), label: v.label }))}
          onValueChange={(v) => setRightVersion(Number(v))}
        />
        {hasSkips && (
          <Button
            type="button"
            size="xs"
            variant="outline"
            aria-pressed={changesOnly}
            onClick={() => setChangesOnly((prev) => !prev)}
          >
            {changesOnly ? (ko ? "전체 보기" : "Full diff") : ko ? "변경 부분만" : "Changes only"}
          </Button>
        )}
        <span className="ml-auto tabular-nums text-muted-foreground">
          <span className="text-success-foreground">+{added}</span>{" "}
          <span className="text-destructive-foreground">-{removed}</span>
        </span>
      </div>
      {changedSections.length > 0 && (
        <div
          data-report="changed-sections"
          className="flex flex-wrap items-center gap-1.5 text-meta text-muted-foreground"
        >
          <span>{ko ? "변경된 섹션" : "Changed sections"}</span>
          {changedSections.map((title) => (
            <span
              key={title}
              className="rounded-sm border border-border/70 bg-muted/40 px-1.5 py-0.5 text-foreground"
            >
              {title}
            </span>
          ))}
        </div>
      )}
      <ResearchFailureNotice failure={leftDoc.failure} onRetry={() => void leftDoc.refresh()} />
      <ResearchFailureNotice failure={rightDoc.failure} onRetry={() => void rightDoc.refresh()} />
      {leftDoc.loading || rightDoc.loading ? (
        <LoadingText>{text.loading}</LoadingText>
      ) : !leftDoc.value || !rightDoc.value ? null : added === 0 && removed === 0 ? (
        <p className="text-muted-foreground">
          {ko ? "두 버전의 본문이 같아요." : "No differences between these revisions."}
        </p>
      ) : (
        <div className="max-h-96 overflow-auto rounded border bg-background font-mono text-2xs leading-relaxed">
          {displayLines.map((line) =>
            line.kind === "skip" ? (
              <div
                key={line.id}
                data-diff-skip={line.count}
                className="select-none bg-muted/40 py-0.5 text-center text-muted-foreground"
              >
                … {line.count}
                {ko ? "줄 생략" : " unchanged lines"}
              </div>
            ) : (
              <div
                key={line.id}
                className={
                  line.kind === "add"
                    ? "bg-success/10 px-2 text-success-foreground whitespace-pre-wrap wrap-anywhere"
                    : line.kind === "del"
                      ? "bg-destructive/10 px-2 text-destructive-foreground whitespace-pre-wrap wrap-anywhere"
                      : "px-2 text-muted-foreground whitespace-pre-wrap wrap-anywhere"
                }
              >
                <span className="mr-2 inline-block w-3 select-none">
                  {line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "}
                </span>
                {line.text || " "}
              </div>
            ),
          )}
        </div>
      )}
    </section>
  );
}
