import type { StudyMaterial } from "@ntpo/contracts";
import type { ChainStepState } from "./chainScript.ts";
import type { MetricSampleStats, RunFacts } from "./studyChecks.ts";

export type SecondaryMetric = NonNullable<StudyMaterial["secondaryMetrics"]>[number];

export const NUMBER = "(-?\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)";

export const summarizeNumbers = (
  nums: ReadonlyArray<number>,
): { mean: number | null; stdDev: number | null } => {
  if (nums.length === 0) return { mean: null, stdDev: null };
  const mean = nums.reduce((sum, n) => sum + n, 0) / nums.length;
  if (nums.length < 2) return { mean, stdDev: null };
  const variance = nums.reduce((sum, n) => sum + (n - mean) ** 2, 0) / (nums.length - 1);
  return { mean, stdDev: Math.sqrt(variance) };
};

export const finiteOrNull = (value: number | null) =>
  value !== null && Number.isFinite(value) ? value : null;

type Reading = { samples: number[]; unit: string | null };
type Rule = { operator: ">=" | "<="; threshold: number };

const METRIC_KEY = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/u;
// Numbers that programs log next to their metrics but nobody compares.
const NOISE_KEYS = new Set(
  (
    "value samples sample unit units schema version seed pid port step steps epoch epochs " +
    "iteration iterations iter index id run timestamp ts date exit code exit_code real user sys"
  ).split(" "),
);

const isRecord = (raw: unknown): raw is Record<string, unknown> =>
  raw !== null && typeof raw === "object" && !Array.isArray(raw);

const cleanUnit = (raw: unknown): string | null =>
  typeof raw === "string"
    ? raw
        .replace(/[\p{Cc}\p{Cf}<>]+/gu, " ")
        .trim()
        .slice(0, 32) || null
    : null;

const finiteList = (list: unknown[]) =>
  list.filter((v): v is number => typeof v === "number" && Number.isFinite(v));

const readJson = (
  raw: unknown,
  primaryKey: string,
  readings: Map<string, Reading>,
  rules: Map<string, Rule>,
) => {
  if (!isRecord(raw)) return;
  const explicit = isRecord(raw["metrics"]);
  for (const [key, entry] of Object.entries(isRecord(raw["metrics"]) ? raw["metrics"] : raw)) {
    if (!METRIC_KEY.test(key) || key === primaryKey || key === "metric") continue;
    if (!explicit && NOISE_KEYS.has(key.toLowerCase())) continue;
    const rec = isRecord(entry) ? entry : { value: entry };
    const listed = finiteList(Array.isArray(rec["samples"]) ? rec["samples"] : []);
    const samples = listed.length > 0 ? listed : finiteList([rec["value"]]);
    if (samples.length > 0) readings.set(key, { samples, unit: cleanUnit(rec["unit"]) });
  }
  if (!isRecord(raw["guardrails"])) return;
  for (const [key, rule] of Object.entries(raw["guardrails"])) {
    if (!METRIC_KEY.test(key) || !isRecord(rule)) continue;
    const operator = rule["op"] ?? rule["operator"];
    const threshold = rule["threshold"];
    if (
      (operator === ">=" || operator === "<=") &&
      typeof threshold === "number" &&
      Number.isFinite(threshold)
    )
      rules.set(key, { operator, threshold });
  }
};

// One entry per declared value, in print order, so repeated runs can be told apart.
const readLines = (text: string, primaryKey: string, rules: Map<string, Rule>) => {
  const inline: Map<string, Reading>[] = [];
  const plain: Map<string, Reading>[] = [];
  const pair = new RegExp(
    "^([A-Za-z][A-Za-z0-9_.-]{0,63})\\s*[=:]\\s*" +
      NUMBER +
      "(?:\\s+([A-Za-z\\u00b5\\u03bc%/_-]+))?$",
    "u",
  );
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const json = /^NTPO_METRICS_JSON:\s*(\{.*\})$/u.exec(line);
    if (json?.[1]) {
      const readings = new Map<string, Reading>();
      try {
        readJson(JSON.parse(json[1]), primaryKey, readings, rules);
      } catch {
        // A malformed inline JSON line carries no metrics.
      }
      inline.push(readings);
      continue;
    }
    const match = pair.exec(line);
    const key = match?.[1];
    const value = Number(match?.[2]);
    if (!key || !Number.isFinite(value)) continue;
    if (key === primaryKey || key === "metric" || NOISE_KEYS.has(key.toLowerCase())) continue;
    plain.push(new Map([[key, { samples: [value], unit: cleanUnit(match[3]) }]]));
  }
  return { inline, plain };
};

// Repetitions count only when every one of them reported the metric in one unit.
const poolRepeats = (batches: ReadonlyArray<Map<string, Reading>>, expected: number) => {
  const pooled = new Map<string, Reading>();
  for (const key of new Set(batches.flatMap((batch) => [...batch.keys()]))) {
    const found = batches.flatMap((batch) => batch.get(key) ?? []);
    const units = new Set(found.flatMap((r) => (r.unit ? [r.unit.toLowerCase()] : [])));
    if (found.length !== expected || units.size > 1) continue;
    pooled.set(key, {
      samples: found.flatMap((r) => r.samples),
      unit: found.find((r) => r.unit)?.unit ?? null,
    });
  }
  return pooled;
};

const readStep = (
  step: ChainStepState | null,
  primaryKey: string,
  facts: Pick<RunFacts, "samples">,
  rules: Map<string, Rule>,
): Map<string, Reading> => {
  if (!step) return new Map();
  // The transport keeps the last 4096 bytes of stdout, so a full tail can start mid-line.
  const stdout =
    Buffer.byteLength(step.stdout) >= 4096
      ? step.stdout.slice(step.stdout.indexOf("\n") + 1)
      : step.stdout;
  const { plain } = readLines(stdout, primaryKey, new Map());
  const { inline } = readLines(step.metricLines || stdout, primaryKey, rules);
  if (step.samplesJsonl != null || (facts.samples ?? 1) > 1) {
    const lines = (step.samplesJsonl ?? "").split("\n");
    if (lines.at(-1) === "") lines.pop();
    const expected = facts.samples ?? lines.length;
    const batches = lines.map((line) => {
      const readings = new Map<string, Reading>();
      if (!line.trim().startsWith("{")) {
        const parsed = readLines(line, primaryKey, rules);
        return parsed.inline[0] ?? parsed.plain[0] ?? readings;
      }
      try {
        readJson(JSON.parse(line), primaryKey, readings, rules);
      } catch {
        // The primary metric already rejects a batch with a malformed line.
      }
      return readings;
    });
    return new Map([
      ...poolRepeats(plain, expected),
      ...poolRepeats(inline, expected),
      ...(lines.length === expected ? poolRepeats(batches, expected) : []),
    ]);
  }
  const file = new Map<string, Reading>();
  if (step.metricsJson)
    try {
      readJson(JSON.parse(step.metricsJson), primaryKey, file, rules);
    } catch {
      // Fall back to the values printed on stdout.
    }
  return new Map([...plain, ...inline, file].flatMap((readings) => [...readings]));
};

// Averaging can move an exact value by one bit, which must not decide a guardrail or a verdict.
export const rounded = (value: number) => Number(value.toPrecision(12));

const meets = (rule: Rule, value: number) =>
  rule.operator === ">="
    ? rounded(value) >= rounded(rule.threshold)
    : rounded(value) <= rounded(rule.threshold);

export const collectSecondaryMetrics = (
  baseStep: ChainStepState | null,
  condStep: ChainStepState | null,
  primaryKey: string,
  facts: Pick<RunFacts, "metricUnit" | "samples">,
  primaryStats: (
    step: ChainStepState | null,
    metricKey: string,
    facts: Pick<RunFacts, "metricUnit" | "samples">,
  ) => MetricSampleStats,
): SecondaryMetric[] => {
  const rules = new Map<string, Rule>();
  const base = readStep(baseStep, primaryKey, facts, rules);
  const cond = readStep(condStep, primaryKey, facts, rules);
  // A guardrail on the primary metric still has to be evaluated.
  if (rules.has(primaryKey))
    for (const [step, readings] of [
      [baseStep, base],
      [condStep, cond],
    ] as const) {
      const { samples, unit } = primaryStats(step, primaryKey, facts);
      if (samples.length > 0)
        readings.set(primaryKey, {
          samples: [...samples],
          unit: cleanUnit(unit ?? facts.metricUnit),
        });
    }
  const rank = (m: SecondaryMetric) =>
    m.guardrail
      ? m.guardrail.passed
        ? 1
        : 0
      : m.baseline !== null && m.condition !== null
        ? 2
        : 3;
  return [...new Set([...rules.keys(), ...base.keys(), ...cond.keys()])]
    .flatMap((metric): SecondaryMetric[] => {
      const b = base.get(metric);
      const c = cond.get(metric);
      const rule = rules.get(metric);
      const unit = c?.unit ?? b?.unit ?? null;
      // One row has one unit, so a baseline in another unit is left out, not relabelled.
      const comparable = !b?.unit || b.unit.toLowerCase() === unit?.toLowerCase();
      const before = summarizeNumbers(comparable ? (b?.samples ?? []) : []);
      const after = summarizeNumbers(c?.samples ?? []);
      const baseline = finiteOrNull(before.mean);
      const condition = finiteOrNull(after.mean);
      const baselineStdDev = finiteOrNull(before.stdDev);
      const conditionStdDev = finiteOrNull(after.stdDev);
      if (baseline === null && condition === null && !rule) return [];
      return [
        {
          metric,
          ...(unit !== null ? { unit } : {}),
          baseline,
          condition,
          ...(baselineStdDev !== null ? { baselineStdDev } : {}),
          ...(conditionStdDev !== null ? { conditionStdDev } : {}),
          ...(rule
            ? {
                guardrail: {
                  operator: rule.operator,
                  threshold: rule.threshold,
                  passed: condition !== null && meets(rule, condition),
                },
              }
            : {}),
        },
      ];
    })
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, 12);
};
