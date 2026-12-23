import type {
  ProjectId,
  ResearchReportDocument,
  ResearchReportId,
  ResearchReview,
} from "@ntpo/contracts";
import { useState } from "react";
import { LoadingText } from "~/components/micro/loading";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { useResearchResource } from "../context";
import { useResearchLocale, useResearchText } from "../i18n";
import { ResearchFailureNotice } from "../ui";

interface DiffLine {
  readonly id: string;
  readonly kind: "same" | "add" | "del";
  readonly text: string;
}

function diffLines(beforeText: string, afterText: string): ReadonlyArray<DiffLine> {
  const a = beforeText.split(/\r?\n/);
  const b = afterText.split(/\r?\n/);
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
        <span className="ml-auto tabular-nums text-muted-foreground">
          <span className="text-success-foreground">+{added}</span>{" "}
          <span className="text-destructive-foreground">-{removed}</span>
        </span>
      </div>
      <ResearchFailureNotice failure={leftDoc.failure} onRetry={() => void leftDoc.refresh()} />
      <ResearchFailureNotice failure={rightDoc.failure} onRetry={() => void rightDoc.refresh()} />
      {leftDoc.loading || rightDoc.loading ? (
        <LoadingText>{text.loading}</LoadingText>
      ) : added === 0 && removed === 0 ? (
        <p className="text-muted-foreground">
          {ko ? "두 버전의 본문이 같아요." : "No differences between these revisions."}
        </p>
      ) : (
        <div className="max-h-96 overflow-auto rounded border bg-background font-mono text-2xs leading-relaxed">
          {lines.map((line) => (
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
          ))}
        </div>
      )}
    </section>
  );
}
