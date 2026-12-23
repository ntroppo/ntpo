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
