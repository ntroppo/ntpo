import "~/index.css";
import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import { AgentMetricsCard, parseAgentMetrics } from "./AgentMetricsCard";

it("parses structured agent-recorded metrics and renders them as unverified", async () => {
  const entries = [
    {
      entryId: "metric_abc123",
      kind: "observation" as const,
      text: "batch-32: p95_ms=74.2 ms vs baseline 100 ms (delta -25.8) (n=3, sd=1.5) [supported] · Lower tail latency",
      source: "agent-run:run-42",
      createdAt: 1000,
    },
    {
      entryId: "note_1",
      kind: "observation" as const,
      text: "Regular observation note without metrics.",
      source: "agent-run:run-42",
      createdAt: 900,
    },
  ];
  expect(parseAgentMetrics(entries)).toHaveLength(1);
  await using screen = await render(<AgentMetricsCard entries={entries} ko />);
  expect(screen.container.querySelector("[data-agent-metrics]")).not.toBeNull();
  await expect.element(screen.getByText("자동 실행 미검증")).toBeVisible();
  await expect.element(screen.getByText("batch-32")).toBeVisible();
  await expect.element(screen.getByText("지지")).toBeVisible();
  await expect.element(screen.getByText("n=3, ±1.5")).toBeVisible();
});

it("reads labels with colons, long units and multi-line notes, and drops a change across units", () => {
  const parse = (text: string) =>
    parseAgentMetrics([
      { entryId: "metric_x", kind: "observation", text, source: "agent-run:run-1", createdAt: 1 },
    ])[0];
  expect(
    parse(
      "lr: 1e-3: speed=5 tokens per sec vs baseline 4 tokens per sec (delta +1) (n=1) [supported] · First line\nSecond line",
    ),
  ).toMatchObject({
    condition: "lr: 1e-3",
    metric: "speed",
    value: "5 tokens per sec",
    delta: "+1",
    summary: "First line\nSecond line",
  });
  expect(
    parse("batch=32: p95=5 s vs baseline 100 ms (delta -95) (n=1) [inconclusive]"),
  ).toMatchObject({ condition: "batch=32", value: "5 s", delta: "-" });
});
