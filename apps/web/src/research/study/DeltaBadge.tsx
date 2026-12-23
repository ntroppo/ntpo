import { Badge } from "~/components/ui/badge";
import { changeLabel, trendOf, trendWord } from "./studyStats";

export function DeltaBadge({
  from,
  to,
  unit,
  lowerIsBetter,
  ko,
}: {
  readonly from: number;
  readonly to: number;
  readonly unit: string;
  readonly lowerIsBetter?: boolean | undefined;
  readonly ko: boolean;
}) {
  const label = changeLabel(from, to, unit, ko);
  if (label === null) return null;
  const trend = trendOf(from, to, lowerIsBetter);
  const word = trendWord(trend, ko);
  return (
    <Badge
      data-trend={trend}
      variant={trend === "better" ? "success" : trend === "worse" ? "error" : "secondary"}
    >
      Δ {label}
      {word && ` · ${word}`}
    </Badge>
  );
}
