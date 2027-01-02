import { assert, it } from "@effect/vitest";
import { canonicalJson } from "@ntpo/shared/researchDirectionContext";
import { summarizeTable, TABLE_SUMMARY_MAX_BYTES } from "./summarizeTable.ts";

const rows = (items: ReadonlyArray<unknown>) =>
  items.map((item) => JSON.stringify(item)).join("\n") + "\n";
const bytes = (value: NonNullable<ReturnType<typeof summarizeTable>>) =>
  Buffer.byteLength(canonicalJson(value));

it("describes each sampled metric and counts absent, null and unreadable values", () => {
  const values = [10, 11, 12, 13, 14, 15, 16, 17, 18, 100];
  const summary = summarizeTable({
    samplesJsonl:
      rows([
        ...values.map((ms, i) => ({ ms, unit: "ms", ...(i < 2 ? { acc: 0.5 } : {}) })),
        { ms: null, acc: "n/a" },
      ]) + '{"ms": NaN}\n{"ms": 1',
  });
  assert.deepEqual(summary, {
    samples: {
      rows: 12,
      invalidRows: 1,
      metrics: {
        ms: {
          count: 10,
          missing: 2,
          min: 10,
          median: 14.5,
          mean: 22.6,
          p95: 63.1,
          max: 100,
          outlierCount: 1,
        },
        acc: {
          count: 2,
          missing: 10,
          min: 0.5,
          median: 0.5,
          mean: 0.5,
          p95: 0.5,
          max: 0.5,
          outlierCount: 0,
        },
      },
    },
  });
});

it("reads the plain lines the sample collector writes", () => {
  const summary = summarizeTable({
    samplesJsonl: 'metric=7\nmetric: 9 ms\n8\nNTPO_METRICS_JSON: {"metric":5}\nnoise\n',
  });
  assert.equal(summary?.samples?.invalidRows, 1);
  assert.deepInclude(summary?.samples?.metrics["metric"], { count: 3, min: 5, max: 9, missing: 1 });
  assert.deepInclude(summary?.samples?.metrics["value"], { count: 1, median: 8 });
});

it("names nested metrics by their path and reads arrays as repeated values", () => {
  const summary = summarizeTable({
    metricsJson: JSON.stringify({
      metrics: { latency: { value: 2, samples: [1, 2, null, 3], unit: "ms" } },
    }),
  });
  assert.isUndefined(summary?.samples);
  assert.deepEqual(Object.keys(summary?.metrics?.metrics ?? {}), [
    "metrics.latency.value",
    "metrics.latency.samples",
  ]);
  assert.deepInclude(summary?.metrics?.metrics["metrics.latency.samples"], {
    count: 3,
    missing: 1,
    mean: 2,
  });
});

it("finds an outlier among values that are otherwise equal", () => {
  const spike = summarizeTable({ metricsJson: JSON.stringify([...Array(30).fill(5), 500]) });
  assert.equal(spike?.metrics?.metrics["value"]?.outlierCount, 1);
  const flat = summarizeTable({ metricsJson: JSON.stringify(Array(30).fill(0.1)) });
  assert.equal(flat?.metrics?.metrics["value"]?.outlierCount, 0);
});

it("never keeps a credential, whether it is a name or a value", () => {
  const secrets = [
    "sk-abcdef123456",
    "ghp_abcdefghij0123456789",
    "AKIAABCDEFGHIJKLMNOP",
    "Bearer abc.def-ghi123",
    "person@example.com",
    "https://user:hunter22@host.example/x",
    "eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl",
    "run?token=abc123456",
  ];
  const summary = summarizeTable({
    samplesJsonl: rows([Object.fromEntries(secrets.map((name, i) => [name, i]))]),
    metricsJson: JSON.stringify({
      api_key: 987654321,
      auth: { password: 987654321 },
      accessToken: [987654321],
      tokens_per_second: 42,
      total_tokens: 7,
      note: "sk-abcdef123456",
    }),
  });
  assert.isNotNull(summary);
  const text = canonicalJson(summary);
  for (const secret of [...secrets, "987654321", "hunter22", "abc123456", "sk-"])
    assert.notInclude(text, secret);
  assert.equal(Object.keys(summary.samples?.metrics ?? {}).length, secrets.length);
  assert.deepEqual(Object.keys(summary.metrics?.metrics ?? {}), [
    "tokens_per_second",
    "total_tokens",
  ]);
  assert.equal(summary.redactedMetrics, 3);
});

it("stays within the byte limit and says how many metrics it left out", () => {
  const wide = Object.fromEntries(
    Array.from({ length: 200 }, (_, i) => [`지표_${i}_${"가".repeat(80)}`, i / 7]),
  );
  const summary = summarizeTable({ samplesJsonl: rows([wide, wide]), metricsJson: rows([wide]) });
  assert.isNotNull(summary);
  assert.isAtMost(bytes(summary), TABLE_SUMMARY_MAX_BYTES);
  const kept = Object.keys(summary.samples?.metrics ?? {}).length;
  assert.isAbove(kept, 0);
  assert.equal(kept + (summary.omittedMetrics ?? 0), 400);
});

it("handles numbers near the floating point limit", () => {
  const summary = summarizeTable({
    metricsJson: "[1.7976931348623157e308,1.7976931348623157e308,-1.7976931348623157e308,1e999]",
  });
  assert.isNotNull(summary);
  assert.doesNotThrow(() => canonicalJson(summary));
  assert.deepInclude(summary.metrics?.metrics["value"], { count: 3, missing: 1 });
});

it("returns nothing when there are no numbers to describe", () => {
  const deep = "[".repeat(5000) + "1" + "]".repeat(5000);
  for (const text of ["", "  \n", "not json", "{}", "null", '{"unit":"ms"}', "[]", deep])
    assert.isNull(summarizeTable({ samplesJsonl: text, metricsJson: text }), text.slice(0, 20));
  assert.isNull(summarizeTable({}));
});
