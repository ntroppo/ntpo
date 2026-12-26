import { type InlineChartSpec, lossRangeText } from "~/components/chat/markdownChartModel";

/**
 * The chart as text `extractMemoryDraftFromMessage` can read. Null for charts
 * that do not report an experiment's outcome, and for a job that still runs.
 */
export function chartMemoryText(spec: InlineChartSpec, ko: boolean): string | null {
  const resultLabel = ko ? "결과" : "Result";
  if (spec.kind === "compare") {
    const values = spec.items
      .map(
        ({ label, before, after, delta }) =>
          `${label} ${before} → ${after}${delta ? ` (${delta})` : ""}`,
      )
      .join(", ");
    return [
      `# ${spec.title ?? (ko ? "전후 비교" : "Before and after")}`,
      `${resultLabel}: ${[values, spec.summary].filter(Boolean).join(". ")}`,
    ].join("\n");
  }
  if (spec.kind === "monitor" && spec.status !== "running") {
    const loss = spec.loss ? lossRangeText(spec.loss) : "";
    const values = [
      spec.stepLabel,
      ...(spec.metrics ?? []).map(({ label, value }) => `${label} ${value}`),
      loss ? `${spec.lossLabel ?? "Loss"} ${loss}` : "",
    ].filter(Boolean);
    return [
      `# ${spec.title ?? (ko ? "학습 작업" : "Training job")}`,
      ...(values.length > 0 ? [`${resultLabel}: ${values.join(", ")}`] : []),
    ].join("\n");
  }
  return null;
}
