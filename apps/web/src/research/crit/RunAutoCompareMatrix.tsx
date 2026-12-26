import type { ResearchStudyRun } from "@ntpo/contracts";
import { Badge } from "~/components/ui/badge";
import { useResearchLocale } from "../i18n";
import type { SecondaryMetricView } from "../study/studyStats";
import {
  buildRunAutoCompareMatrix,
  runCompareCellText,
  runCompareHeading,
  runCompareNote,
  runCompareRowLabel,
  runCompareSummary,
  runStartedText,
} from "./runAutoCompareModel";

/** Compares the latest runs in columns. Renders nothing until two runs can be compared. */
export function RunAutoCompareMatrix({
  runs,
  secondaryMetrics,
  lowerIsBetter,
  metric,
  unit,
  decisionId,
}: {
  readonly runs: ReadonlyArray<ResearchStudyRun>;
  readonly secondaryMetrics?: ReadonlyArray<SecondaryMetricView> | undefined;
  readonly lowerIsBetter?: boolean | undefined;
  readonly metric: string;
  readonly unit: string;
  readonly decisionId?: string | undefined;
}) {
  const ko = useResearchLocale() === "ko";
  const matrix = buildRunAutoCompareMatrix({
    runs,
    secondaryMetrics,
    lowerIsBetter,
    unit,
    decisionId,
  });
  if (!matrix) return null;

  const heading = runCompareHeading(ko);
  const note = runCompareNote(matrix, ko);
  const best = ko ? "최고" : "Best";
  const columnTone = (index: number) => (index === matrix.bestIndex ? "bg-success/8" : "");

  return (
    <section aria-label={heading} className="my-4 min-w-0 space-y-2.5">
      <div>
        <h4 className="text-section font-semibold">{heading}</h4>
        <p className="text-meta text-muted-foreground tabular-nums">
          {runCompareSummary(matrix, metric, unit, ko)}
        </p>
      </div>
      <div className="min-w-0 overflow-x-auto border-y border-border">
        <table className="w-full min-w-max text-sm tabular-nums">
          <caption className="sr-only">{heading}</caption>
          <thead>
            <tr className="border-b border-border align-bottom">
              <th scope="col" className="px-3 py-2 text-start font-medium text-muted-foreground">
                {ko ? "지표" : "Metric"}
              </th>
              {matrix.runs.map((run, index) => (
                <th
                  key={run.runId}
                  scope="col"
                  data-best={index === matrix.bestIndex ? "" : undefined}
                  className={`px-3 py-2 text-end font-medium ${columnTone(index)}`}
                >
                  <div className="ms-auto flex max-w-40 flex-col items-end gap-1">
                    {index === matrix.bestIndex && <Badge variant="success">{best}</Badge>}
                    <span className="wrap-anywhere">{run.conditionLabel}</span>
                    <span className="text-meta font-normal text-muted-foreground">
                      {runStartedText(run, ko)}
                    </span>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {matrix.rows.map((row) => (
              <tr key={row.key}>
                <th scope="row" className="px-3 py-2 text-start font-normal text-muted-foreground">
                  <span className="block max-w-48 wrap-anywhere">
                    {runCompareRowLabel(row, ko)}
                  </span>
                </th>
                {matrix.runs.map((run, index) => {
                  const rowBest = index === row.bestIndex;
                  return (
                    <td
                      key={run.runId}
                      data-row-best={rowBest ? row.key : undefined}
                      className={`px-3 py-2 text-end whitespace-nowrap ${columnTone(index)} ${
                        rowBest ? "font-semibold text-success-foreground" : ""
                      }`}
                    >
                      {runCompareCellText(matrix, row, index, unit, ko)}
                      {rowBest && <span className="sr-only"> ({best})</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {note && <p className="text-meta text-muted-foreground">{note}</p>}
    </section>
  );
}
