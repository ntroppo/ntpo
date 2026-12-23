import { Button } from "~/components/ui/button";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { diffRows } from "../../../../../packages/research-workbench-core/src/locators.ts";
import type {
  DocumentData,
  Version,
  Workspace,
} from "../../../../../packages/research-workbench-core/src/model.ts";
import { shortMeasure } from "./tableMeasures";
import { ReviewDialog } from "./ReviewDialog";
import { tr } from "./translations";

export type CellDiff = {
  id: string;
  row: string;
  field: string;
  before: string;
  after: string;
  numeric: NumericCellDelta | null;
};

export type FileDiff = {
  name: string;
  status: "added" | "removed" | "changed";
  cells?: CellDiff[];
  lines?: { line: number; before: string; after: string }[];
};

export type VersionDiffResult = {
  fromId: string;
  fromSeq: number;
  toSeq: number;
  files: FileDiff[];
  affectedClaims: { id: string; text: string }[];
};

// The change comes from the stored cells; the shown text may already be rounded.
function cellTexts(before: string | undefined, after: string | undefined) {
  const short = (text: string | undefined) =>
    text === undefined ? tr("없음") : shortMeasure(text);
  const same = short(before) === short(after);
  return {
    before: same && before !== undefined ? before : short(before),
    after: same && after !== undefined ? after : short(after),
    numeric:
      before === undefined || after === undefined ? null : computeNumericCellDelta(before, after),
  };
}

function autoDiffCsv(before: string[][], after: string[][]) {
  const header = after[0] ?? before[0] ?? [];
  const colCount = Math.max(before[0]?.length ?? 0, after[0]?.length ?? 0);
  for (let col = 0; col < colCount; col++) {
    try {
      const diffs = diffRows(before, after, col).slice(0, 200);
      return diffs.map((d) => ({
        id: `${d.id}:${d.column}`,
        row: shortMeasure(d.id),
        field: header[d.column] || tr("열") + " " + String(d.column + 1),
        ...cellTexts(d.before, d.after),
      }));
    } catch {
      // Try next column for a unique row identifier.
    }
  }
  const fallback: CellDiff[] = [];
  const maxRows = Math.max(before.length, after.length);
  for (let r = 1; r < maxRows && fallback.length < 200; r++) {
    const left = before[r] ?? [];
    const right = after[r] ?? [];
    const label = shortMeasure(
      right[0]?.trim() || left[0]?.trim() || tr("행") + " " + String(r + 1),
    );
    const width = Math.max(left.length, right.length);
    for (let c = 0; c < width && fallback.length < 200; c++) {
      const beforeCell = left[c];
      const afterCell = right[c];
      if (beforeCell !== afterCell) {
        fallback.push({
          id: `${r}:${c}`,
          row: label,
          field: header[c] || tr("열") + " " + String(c + 1),
          ...cellTexts(beforeCell, afterCell),
        });
      }
    }
  }
  return fallback;
}

// Bounded like ReportRevisionDiff: past the LCS budget the differing middle is one replacement.
export function diffTextLines(beforeText: string, afterText: string, limit = 150) {
  const a = beforeText.split(/\r?\n/u);
  const b = afterText.split(/\r?\n/u);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  const left = a.slice(head, a.length - tail);
  const right = b.slice(head, b.length - tail);
  const m = left.length,
    n = right.length;
  const ops: ("same" | "del" | "add")[] = [];
  if (m * n > 250_000)
    ops.push(...left.map(() => "del" as const), ...right.map(() => "add" as const));
  else {
    // Row-major (m + 1) × (n + 1) table of common-subsequence lengths from (i, j) onward.
    const dp = new Uint32Array((m + 1) * (n + 1));
    const at = (i: number, j: number) => dp[i * (n + 1) + j] ?? 0;
    for (let i = m - 1; i >= 0; i--)
      for (let j = n - 1; j >= 0; j--)
        dp[i * (n + 1) + j] =
          left[i] === right[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    let i = 0,
      j = 0;
    while (i < m || j < n) {
      if (i < m && j < n && left[i] === right[j]) {
        ops.push("same");
        i++;
        j++;
      } else if (j >= n || (i < m && at(i + 1, j) >= at(i, j + 1))) {
        ops.push("del");
        i++;
      } else {
        ops.push("add");
        j++;
      }
    }
  }
  const lines: { line: number; before: string; after: string }[] = [];
  let i = head,
    j = head;
  for (let k = 0; k < ops.length && lines.length < limit;) {
    if (ops[k] === "same") {
      i++;
      j++;
      k++;
      continue;
    }
    const removed: string[] = [],
      added: string[] = [];
    const line = j + 1;
    for (; k < ops.length && ops[k] !== "same"; k++)
      if (ops[k] === "del") removed.push(a[i++] ?? "");
      else added.push(b[j++] ?? "");
    lines.push({ line, before: removed.join("\n"), after: added.join("\n") });
  }
  return lines;
}

export async function buildVersionDiff(
  old: Version,
  current: Version,
  state: Workspace,
  readDoc: (version: string, file: string) => Promise<DocumentData>,
): Promise<VersionDiffResult> {
  const files: FileDiff[] = [];
  for (const f of old.files) {
    if (!current.files.some((n) => n.name === f.name)) {
      files.push({ name: f.name, status: "removed" });
    }
  }
  for (const f of current.files) {
    const prior = old.files.find((o) => o.name === f.name);
    if (!prior) {
      files.push({ name: f.name, status: "added" });
      continue;
    }
    if (f.sha === prior.sha) continue;
    const [a, b] = await Promise.all([readDoc(old.id, f.name), readDoc(current.id, f.name)]);
    if (a.rows && b.rows) {
      files.push({ name: f.name, status: "changed", cells: autoDiffCsv(a.rows, b.rows) });
    } else if (f.kind !== "image") {
      files.push({ name: f.name, status: "changed", lines: diffTextLines(a.text, b.text) });
    } else {
      files.push({ name: f.name, status: "changed" });
    }
  }
  const affectedClaims = (current.changed ?? [])
    .map((id) => state.claims.find((c) => c.id === id))
    .filter((c): c is NonNullable<typeof c> => !!c)
    .map((c) => ({ id: c.id, text: c.text }));
  return { fromId: old.id, fromSeq: old.seq, toSeq: current.seq, files, affectedClaims };
}

export type NumericCellDelta = {
  beforeNum: number;
  afterNum: number;
  delta: number;
  pct: number | null;
  unit: string;
};

const NUMERIC_TOKEN =
  /^([+\-−]?(?:\d{1,3}(?:,\d{3})+(?:\.\d*)?|\d+(?:\.\d*)?|\.\d+)(?:[eE][+\-−]?\d+)?)\s*([a-zA-Z%µμ/°]+)?$/u;
const numberOf = (text: string) => Number(text.replaceAll(",", "").replaceAll("−", "-"));
// Case carries meaning in a unit (mW and MW, kb and kB); the two micro signs do not differ.
const unitText = (unit: string | undefined) => (unit ?? "").replaceAll("μ", "µ");

export function computeNumericCellDelta(before: string, after: string): NumericCellDelta | null {
  const b = NUMERIC_TOKEN.exec(before.trim());
  const a = NUMERIC_TOKEN.exec(after.trim());
  if (!b?.[1] || !a?.[1]) return null;
  const unit = unitText(a[2]);
  if (unitText(b[2]) !== unit) return null;
  const beforeNum = numberOf(b[1]);
  const afterNum = numberOf(a[1]);
  if (!Number.isFinite(beforeNum) || !Number.isFinite(afterNum)) return null;
  const delta = afterNum - beforeNum;
  const pct = beforeNum !== 0 ? (delta / Math.abs(beforeNum)) * 100 : null;
  return {
    beforeNum,
    afterNum,
    delta,
    pct: pct !== null && Number.isFinite(pct) ? pct : null,
    unit,
  };
}

function formatCellDelta(info: NumericCellDelta): string {
  const sign = info.delta > 0 ? "+" : info.delta < 0 ? "−" : "";
  const abs = Math.abs(info.delta);
  const mag = abs === 0 ? "0" : abs >= 100 ? abs.toFixed(1) : Number(abs.toPrecision(4)).toString();
  const unitPart = info.unit ? (info.unit === "%" ? " %p" : ` ${info.unit}`) : "";
  const pctPart =
    info.unit !== "%" && info.pct !== null && info.delta !== 0
      ? ` (${info.pct > 0 ? "+" : "−"}${Math.abs(info.pct).toFixed(1)}%)`
      : "";
  return `${sign}${mag}${unitPart}${pctPart}`;
}

export function VersionDiffDialog({
  diff,
  loading,
  dismiss,
  onSelectClaim,
  bases,
  onBase,
}: {
  diff: VersionDiffResult | null;
  loading: boolean;
  dismiss: () => void;
  onSelectClaim: (id: string) => void;
  bases: readonly Version[];
  onBase: (id: string) => void;
}) {
  const title = diff
    ? `${tr("버전")} ${diff.fromSeq} → ${tr("버전")} ${diff.toSeq}`
    : tr("변경점 비교");
  const statusLabel = {
    added: tr("추가"),
    removed: tr("삭제"),
    changed: tr("변경"),
  };
  const numericCount = (diff?.files ?? []).reduce(
    (sum, file) =>
      sum +
      (file.cells ?? []).filter((cell) => cell.numeric !== null && cell.numeric.delta !== 0).length,
    0,
  );
  return (
    <ReviewDialog withHeader wide title={title} focusId="jump-diff" dismiss={dismiss}>
      <div id="jump-diff" tabIndex={-1} className="space-y-4 outline-none">
        {diff && bases.length > 1 && (
          <ChoiceSelect
            inline
            aria-label={tr("비교 기준")}
            value={diff.fromId}
            disabled={loading}
            options={bases.map((v) => ({
              value: v.id,
              label: tr("버전") + " " + String(v.seq),
            }))}
            onValueChange={onBase}
          />
        )}
        {loading && !diff ? (
          <p className="text-sm text-muted-foreground">{tr("변경 내용을 비교하고 있어요…")}</p>
        ) : !diff || (!diff.files.length && !diff.affectedClaims.length) ? (
          <p className="text-sm text-muted-foreground">{tr("내용이 같아요.")}</p>
        ) : (
          <>
            {(numericCount > 0 || diff.affectedClaims.length > 0) && (
              <div
                data-review="diff-summary"
                className="flex flex-wrap items-center gap-2 rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-sm tabular-nums"
              >
                {numericCount > 0 && (
                  <span className="font-medium text-info-foreground">
                    {tr("수치 변경 {n}건").replace("{n}", String(numericCount))}
                  </span>
                )}
                {numericCount > 0 && diff.affectedClaims.length > 0 && (
                  <span aria-hidden className="text-muted-foreground">
                    ·
                  </span>
                )}
                {diff.affectedClaims.length > 0 && (
                  <span className="font-medium text-warning-foreground">
                    {tr("영향 받은 주장 {n}건").replace("{n}", String(diff.affectedClaims.length))}
                  </span>
                )}
              </div>
            )}
            {diff.affectedClaims.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-section font-medium text-muted-foreground">
                  {tr("영향 받은 주장")} ({diff.affectedClaims.length})
                </h3>
                <div className="space-y-1">
                  {diff.affectedClaims.map((claim) => (
                    <Button
                      key={claim.id}
                      variant="ghost"
                      size="sm-multiline"
                      className="w-full justify-start text-left"
                      onClick={() => {
                        dismiss();
                        onSelectClaim(claim.id);
                      }}
                    >
                      {claim.text}
                    </Button>
                  ))}
                </div>
              </section>
            )}
            {diff.files.length > 0 && (
              <section className="space-y-3">
                {diff.files.map((file) => (
                  <div
                    key={file.name}
                    className="space-y-2 rounded-lg border border-border bg-muted/20 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-foreground">{file.name}</span>
                      <span className="rounded bg-muted px-1.5 py-0.5 text-sm text-muted-foreground">
                        {statusLabel[file.status]}
                      </span>
                    </div>
                    {file.cells && file.cells.length > 0 && (
                      <div className="max-h-60 overflow-auto">
                        <table className="w-full border-collapse text-meta tabular-nums">
                          <thead>
                            <tr className="border-b border-border text-left text-muted-foreground">
                              <th className="py-1 pr-3 font-medium">{tr("항목")}</th>
                              <th className="py-1 pr-3 font-medium">{tr("열")}</th>
                              <th className="py-1 pr-3 font-medium">{tr("이전")}</th>
                              <th className="py-1 pr-3 font-medium">{tr("이후")}</th>
                              <th className="py-1 font-medium text-right">{tr("변화")}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/60">
                            {file.cells.map((cell) => {
                              const { numeric } = cell;
                              return (
                                <tr key={cell.id}>
                                  <td className="py-1.5 pr-3 text-foreground">{cell.row}</td>
                                  <td className="py-1.5 pr-3 text-muted-foreground">
                                    {cell.field}
                                  </td>
                                  <td className="py-1.5 pr-3 text-muted-foreground">
                                    {cell.before}
                                  </td>
                                  <td className="py-1.5 pr-3 font-medium text-foreground">
                                    {cell.after}
                                  </td>
                                  <td
                                    className={
                                      "py-1.5 text-right font-medium whitespace-nowrap " +
                                      (numeric && numeric.delta !== 0
                                        ? "text-info-foreground"
                                        : "text-muted-foreground")
                                    }
                                  >
                                    {numeric ? formatCellDelta(numeric) : "-"}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {file.lines && file.lines.length > 0 && (
                      <ul className="max-h-60 space-y-1.5 overflow-auto text-sm">
                        {file.lines.map((entry) => (
                          <li
                            key={entry.line}
                            className="space-y-0.5 rounded bg-background/70 px-2.5 py-1.5"
                          >
                            <span className="text-muted-foreground">
                              {entry.line}
                              {tr("줄")}
                            </span>
                            {entry.before && (
                              <p className="whitespace-pre-wrap text-muted-foreground line-through">
                                {entry.before}
                              </p>
                            )}
                            {entry.after && (
                              <p className="whitespace-pre-wrap text-foreground">{entry.after}</p>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </section>
            )}
          </>
        )}
      </div>
    </ReviewDialog>
  );
}
