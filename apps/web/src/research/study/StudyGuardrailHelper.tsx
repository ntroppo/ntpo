import { useId, useState } from "react";
import { Button } from "~/components/ui/button";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { Input } from "~/components/ui/input";
import { DisclosureSummary } from "../ui";
import type { initialSetup } from "./setupDraft";

type Draft = typeof initialSetup;
export type GuardrailHelperOperator = ">=" | "<=";

const METRIC_KEY = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/u;

/** Builds a portable shell line emitting an inline NTPO_METRICS_JSON guardrail payload. */
export function buildGuardrailSnippet({
  metric,
  unit,
  operator,
  threshold,
  sampleValue,
  primaryMetric,
}: {
  readonly metric: string;
  readonly unit: string;
  readonly operator: GuardrailHelperOperator;
  readonly threshold: string;
  readonly sampleValue?: number | undefined;
  readonly primaryMetric?: string | undefined;
}): string | null {
  const cleanMetric = metric.trim();
  // The collector reads a metric named "metric" as the study's primary metric.
  if (!METRIC_KEY.test(cleanMetric) || cleanMetric === "metric") return null;
  const parsedThreshold = Number(threshold.trim());
  if (!threshold.trim() || !Number.isFinite(parsedThreshold)) return null;
  const cleanUnit = unit
    .replace(/[\p{Cc}\p{Cf}<>'"\\]/gu, "")
    .trim()
    .slice(0, 32);
  const value =
    sampleValue !== undefined && Number.isFinite(sampleValue) ? sampleValue : parsedThreshold;
  const payload = {
    // The command already measures the primary metric. A placeholder here would replace that reading.
    ...(cleanMetric === primaryMetric?.trim()
      ? {}
      : { metrics: { [cleanMetric]: cleanUnit ? { value, unit: cleanUnit } : { value } } }),
    guardrails: {
      [cleanMetric]: { operator, threshold: parsedThreshold },
    },
  };
  return `echo 'NTPO_METRICS_JSON:${JSON.stringify(payload)}'`;
}

/**
 * Puts the line before the command. Repeated runs keep only the last metric line, which has to
 * stay the command's own primary metric, and a trailing echo would hide the command's exit code.
 */
export function withGuardrail(command: string, line: string): string {
  return command.trim() ? `${line}\n${command}` : line;
}

export function StudyGuardrailHelper({
  draft,
  patch,
  busy,
  ko,
}: {
  readonly draft: Draft;
  readonly patch: (values: Partial<Draft>) => void;
  readonly busy: boolean;
  readonly ko: boolean;
}) {
  const id = useId();
  const [metric, setMetric] = useState("accuracy");
  const [unit, setUnit] = useState("%");
  const [operator, setOperator] = useState<GuardrailHelperOperator>(">=");
  const [threshold, setThreshold] = useState("95");
  const [notice, setNotice] = useState<"" | "appended" | "exists" | "copied">("");

  const snippet = buildGuardrailSnippet({
    metric,
    unit,
    operator,
    threshold,
    primaryMetric: draft.metric,
  });

  const flash = (next: "appended" | "exists" | "copied") => {
    setNotice(next);
    window.setTimeout(() => setNotice((prev) => (prev === next ? "" : prev)), 2200);
  };

  const addTo = (cmd: string, line: string) => {
    if (cmd.includes(`"guardrails":{"${metric.trim()}"`)) return cmd;
    return withGuardrail(cmd, line);
  };

  const handleAppend = () => {
    if (!snippet) return;
    const nextBase = addTo(draft.baselineCommand, snippet);
    const nextExp = addTo(draft.experimentCommand, snippet);
    if (nextBase === draft.baselineCommand && nextExp === draft.experimentCommand) {
      flash("exists");
      return;
    }
    patch({
      baselineCommand: nextBase,
      experimentCommand: nextExp,
    });
    flash("appended");
  };

  const handleCopy = () => {
    if (!snippet) return;
    void navigator.clipboard?.writeText(snippet).then(() => flash("copied"));
  };

  const operatorOptions = [
    { value: ">=", label: ko ? ">= (이상)" : ">= (at least)" },
    { value: "<=", label: ko ? "<= (이하)" : "<= (at most)" },
  ] as const satisfies ReadonlyArray<{ value: GuardrailHelperOperator; label: string }>;

  return (
    <details className="rounded-lg border border-border/70 bg-muted/20 px-3 py-2 text-sm">
      <DisclosureSummary>
        {ko ? "보조·보호 지표 추가 도우미" : "Secondary & guardrail metric helper"}
      </DisclosureSummary>
      <div className="mt-3 grid min-w-0 gap-3">
        <p className="text-meta text-muted-foreground">
          {ko
            ? "보호 지표 이름과 기준을 넣으면 명령 앞에 둘 NTPO_METRICS_JSON 한 줄을 만들어 드려요. 예시 값은 실제 측정값으로 바꾸고, 주 지표는 마지막에 출력해 주세요."
            : "Set a metric and threshold to generate an NTPO_METRICS_JSON line that goes before your commands. Replace the placeholder value with your measured reading, and print the primary metric last."}
        </p>
        <div className="grid min-w-0 gap-3 sm:grid-cols-4">
          <div className="grid gap-1">
            <label htmlFor={id + "metric"} className="text-meta font-medium">
              {ko ? "지표 이름" : "Metric"}
            </label>
            <Input
              id={id + "metric"}
              value={metric}
              disabled={busy}
              placeholder="accuracy"
              maxLength={64}
              spellCheck={false}
              onChange={(event) => setMetric(event.target.value)}
            />
          </div>
          <div className="grid gap-1">
            <label htmlFor={id + "unit"} className="text-meta font-medium">
              {ko ? "단위" : "Unit"}
            </label>
            <Input
              id={id + "unit"}
              value={unit}
              disabled={busy}
              placeholder="%"
              maxLength={32}
              onChange={(event) => setUnit(event.target.value)}
            />
          </div>
          <div className="grid gap-1">
            <label htmlFor={id + "op"} className="text-meta font-medium">
              {ko ? "조건" : "Condition"}
            </label>
            <ChoiceSelect
              id={id + "op"}
              aria-label={ko ? "보호 조건 연산자" : "Guardrail operator"}
              value={operator}
              options={operatorOptions}
              disabled={busy}
              onValueChange={setOperator}
            />
          </div>
          <div className="grid gap-1">
            <label htmlFor={id + "threshold"} className="text-meta font-medium">
              {ko ? "기준값" : "Threshold"}
            </label>
            <Input
              id={id + "threshold"}
              inputMode="decimal"
              value={threshold}
              disabled={busy}
              placeholder="95"
              onChange={(event) => setThreshold(event.target.value)}
            />
          </div>
        </div>
        {snippet ? (
          <pre className="whitespace-pre-wrap break-all rounded-md border border-border/60 bg-background px-2.5 py-2 font-mono text-xs leading-relaxed text-foreground">
            <code>{snippet}</code>
          </pre>
        ) : (
          <p role="alert" className="text-meta text-warning-foreground">
            {ko
              ? "영문으로 시작하는 지표 이름과 숫자 기준값을 입력해 주세요."
              : "Enter a metric name starting with a letter and a numeric threshold."}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || !snippet}
            onClick={handleAppend}
          >
            {ko ? "실험 명령에 추가" : "Add to commands"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy || !snippet}
            onClick={handleCopy}
          >
            {ko ? "스니펫 복사" : "Copy snippet"}
          </Button>
          <span role="status" aria-live="polite" className="text-meta text-muted-foreground">
            {notice === "appended"
              ? ko
                ? "기준선·실험 명령에 추가했어요."
                : "Added to baseline and experiment commands."
              : notice === "exists"
                ? ko
                  ? "이미 같은 보호 지표가 들어 있어요."
                  : "That guardrail is already in the commands."
                : notice === "copied"
                  ? ko
                    ? "클립보드에 복사했어요."
                    : "Copied to clipboard."
                  : ""}
          </span>
        </div>
      </div>
    </details>
  );
}
