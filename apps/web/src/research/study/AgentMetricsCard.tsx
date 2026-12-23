import type { ResearchStudyEntry } from "@ntpo/contracts";
import { Badge } from "~/components/ui/badge";

export interface ParsedAgentMetric {
  readonly entryId: string;
  readonly condition: string;
  readonly metric: string;
  readonly value: string;
  readonly baseline: string;
  readonly delta: string;
  readonly samples: string;
  readonly assessment: "supported" | "contradicted" | "inconclusive" | null;
  readonly summary: string;
  readonly createdAt: number;
}

const AGENT_METRIC_RE =
  /^(.+?):\s+((?:(?!:\s)[^=])+)=([^\s:=]+(?:\s+[^=]+?)?)\s+vs\s+baseline\s+(.+?)\s+\(delta\s+([^)]+)\)\s+\(n=(\d+)(?:,\s*sd=([^)]+))?\)\s+\[(supported|contradicted|inconclusive)\](?:\s*·\s*(.*))?$/su;

const unitOf = (value: string) =>
  value
    .trim()
    .replace(/^\S+\s*/u, "")
    .toLowerCase();

export function parseAgentMetrics(
  entries: ReadonlyArray<ResearchStudyEntry> | undefined,
): ParsedAgentMetric[] {
  if (!entries?.length) return [];
  const out: ParsedAgentMetric[] = [];
  for (const entry of entries) {
    if (
      entry.kind !== "observation" ||
      !entry.entryId.startsWith("metric_") ||
      !entry.source?.startsWith("agent-run:")
    )
      continue;
    const match = AGENT_METRIC_RE.exec(entry.text.trim());
    if (!match) continue;
    const [, condition, metric, value, baseline, delta, n, sd, verdict, summary] = match;
    if (!condition || !metric || !value || !baseline || !delta || !n || !verdict) continue;
    out.push({
      entryId: entry.entryId,
      condition: condition.trim(),
      metric: metric.trim(),
      value: value.trim(),
      baseline: baseline.trim(),
      // The recorder subtracts the raw numbers even when their units differ.
      delta: unitOf(value) === unitOf(baseline) ? delta.trim() : "-",
      samples: sd ? `n=${n}, ±${sd}` : `n=${n}`,
      assessment: verdict as ParsedAgentMetric["assessment"],
      summary: summary?.trim() ?? "",
      createdAt: entry.createdAt,
    });
  }
  return out.toSorted((a, b) => b.createdAt - a.createdAt);
}

export function AgentMetricsCard({
  entries,
  ko,
}: {
  readonly entries: ReadonlyArray<ResearchStudyEntry> | undefined;
  readonly ko: boolean;
}) {
  const rows = parseAgentMetrics(entries);
  if (rows.length === 0) return null;

  const badgeLabel = (assessment: ParsedAgentMetric["assessment"]) => {
    if (assessment === "supported") return ko ? "지지" : "Supported";
    if (assessment === "contradicted") return ko ? "반박" : "Contradicted";
    return ko ? "보류" : "Inconclusive";
  };

  return (
    <section
      aria-label={
        ko ? "에이전트 보고 수치 (자동 실행 미검증)" : "Agent-reported metrics (unverified)"
      }
      data-agent-metrics
      className="my-4 min-w-0 space-y-2.5 tabular-nums"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-section font-semibold">
          {ko ? "에이전트 보고 수치" : "Agent-reported metrics"}
        </h4>
        <Badge variant="warning">{ko ? "자동 실행 미검증" : "Unverified"}</Badge>
      </div>
      <div className="min-w-0 overflow-x-auto rounded-md border border-border">
        <table className="w-full min-w-[28rem] text-start text-sm">
          <thead className="bg-muted/60 text-meta text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 text-start font-medium">
                {ko ? "조건" : "Condition"}
              </th>
              <th scope="col" className="px-3 py-2 text-end font-medium">
                {ko ? "기준선" : "Baseline"}
              </th>
              <th scope="col" className="px-3 py-2 text-end font-medium">
                {ko ? "측정값" : "Value"}
              </th>
              <th scope="col" className="px-3 py-2 text-end font-medium">
                Δ
              </th>
              <th scope="col" className="px-3 py-2 text-center font-medium">
                {ko ? "표본" : "Samples"}
              </th>
              <th scope="col" className="px-3 py-2 text-center font-medium">
                {ko ? "판단" : "Verdict"}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr key={row.entryId}>
                <th scope="row" className="px-3 py-2 text-start font-medium">
                  <span className="block">{row.condition}</span>
                  {row.summary && (
                    <span className="block text-2xs font-normal text-muted-foreground">
                      {row.summary}
                    </span>
                  )}
                </th>
                <td className="px-3 py-2 text-end text-muted-foreground">{row.baseline}</td>
                <td className="px-3 py-2 text-end font-semibold">{row.value}</td>
                <td className="px-3 py-2 text-end">{row.delta}</td>
                <td className="px-3 py-2 text-center text-meta text-muted-foreground">
                  {row.samples}
                </td>
                <td className="px-3 py-2 text-center">
                  <Badge
                    variant={
                      row.assessment === "supported"
                        ? "success"
                        : row.assessment === "contradicted"
                          ? "error"
                          : "secondary"
                    }
                  >
                    {badgeLabel(row.assessment)}
                  </Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
