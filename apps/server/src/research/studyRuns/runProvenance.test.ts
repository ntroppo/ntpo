import { assert, it } from "@effect/vitest";
import type { ChainStatus, ChainStepState } from "./chainScript.ts";
import { stepSummary } from "./runProvenance.ts";

const step = (overrides: Partial<ChainStepState> = {}): ChainStepState => ({
  code: 0,
  wallMs: 10,
  cpuMs: 5,
  stdout: "median_ms=9\n",
  stderr: "",
  started: true,
  ...overrides,
});
const summaryOf = (steps: ChainStatus["steps"]) =>
  JSON.parse(
    stepSummary(
      {
        present: true,
        alive: false,
        done: true,
        cancelled: false,
        overrunAt: null,
        followUpSkipped: null,
        boot: null,
        judged: true,
        verdict: null,
        steps,
      },
      false,
      { id: "local-machine", label: "Local", mode: "local", sshHost: null },
      "f".repeat(64),
    ),
  );

it("adds a table summary only for the steps that wrote numbers", () => {
  const plain = summaryOf({ 1: step(), 2: step(), 3: null });
  assert.notProperty(plain, "tableSummary");

  const measured = summaryOf({
    1: step(),
    2: step({ samplesJsonl: '{"ms":8}\n{"ms":10}\n', metricsJson: '{"ms":9}' }),
    3: null,
  });
  const { tableSummary, artifacts, ...rest } = measured;
  const { artifacts: plainArtifacts, ...plainRest } = plain;
  assert.deepEqual(rest, plainRest);
  assert.deepEqual(artifacts.baseline, plainArtifacts.baseline);
  assert.hasAllKeys(artifacts.condition.samplesJsonl, ["sha256", "byteLength"]);
  assert.hasAllKeys(tableSummary, ["condition"]);
  assert.deepInclude(tableSummary.condition.samples.metrics.ms, { count: 2, mean: 9 });
  assert.deepInclude(tableSummary.condition.metrics.metrics.ms, { count: 1, mean: 9 });
});
