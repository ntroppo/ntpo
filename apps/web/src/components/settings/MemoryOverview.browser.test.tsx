import { EnvironmentId, MemorySpaceId, type MemoryOverview } from "@ntpo/contracts";
import * as Option from "effect/Option";
import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import {
  MemoryOverviewFilter,
  MemoryOverviewSection,
  type MemoryOverviewCell,
} from "./MemoryOverview";

const spark = EnvironmentId.make("spark");
const laptop = EnvironmentId.make("laptop");
const memorySpaceId = MemorySpaceId.make("00000000-0000-4000-8000-000000000001");
const paper = {
  kind: "project",
  projectKey: { kind: "repository", groupingKey: "github.com/lab/paper" },
} as const;
const state = vi.hoisted(() => ({ rows: [] as unknown }));

vi.mock("../../state/memory", () => ({ memoryEnvironment: { overview: () => null } }));
vi.mock("../../state/query", () => ({
  useEnvironmentQuery: () => ({ data: Option.some({ rows: state.rows }) }),
}));
vi.mock("../../state/environments", async (original) => ({
  ...(await original<typeof import("../../state/environments")>()),
  useEnvironments: () => ({
    environments: [
      { environmentId: "spark", label: "Spark" },
      { environmentId: "laptop", label: "Laptop" },
    ],
  }),
}));
vi.mock("../../state/entities", async (original) => ({
  ...(await original<typeof import("../../state/entities")>()),
  useProjects: () => [
    { title: "Paper", repositoryIdentity: { canonicalKey: "github.com/lab/paper" } },
  ],
}));

function setup(rows: MemoryOverview["rows"]) {
  state.rows = rows;
}

function Overview() {
  const [cell, setCell] = useState<MemoryOverviewCell | null>(null);
  const shared = { environmentId: spark, memorySpaceId };
  return (
    <>
      <MemoryOverviewSection {...shared} selected={cell} onSelect={setCell} />
      {cell ? <MemoryOverviewFilter {...shared} cell={cell} onClear={() => setCell(null)} /> : null}
    </>
  );
}

it("shows who saved what per project and narrows to one device's number and back", async () => {
  using _now = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-10-15T02:00:00.000Z"));
  const lastSavedAtUtc = "2026-10-15T00:00:00.000Z";
  setup([
    { scope: paper, environmentId: laptop, count: 41, lastSavedAtUtc },
    { scope: { kind: "user" }, environmentId: spark, count: 3, lastSavedAtUtc },
  ]);
  await using _screen = await render(<Overview />);

  const rows = page.getByRole("row");
  await expect.element(rows.nth(0)).toHaveTextContent("ProjectSparkLaptopLast saved");
  await expect.element(rows.nth(1)).toHaveTextContent("Shared by all projects3–2 hr. ago");
  await expect.element(rows.nth(2)).toHaveTextContent("Paper–412 hr. ago");

  const number = page.getByRole("button", { name: "Paper, 41 memories saved on Laptop" });
  await number.click();
  await expect.element(number).toHaveAttribute("aria-pressed", "true");
  await expect.element(page.getByText("Paper · Laptop · 41 memories")).toBeInTheDocument();
  await page.getByRole("button", { name: "Show all devices" }).click();
  await expect.element(number).toHaveAttribute("aria-pressed", "false");
});

it("still names this device and the shared row before anything is saved", async () => {
  setup([]);
  await using _screen = await render(<Overview />);
  await expect.element(page.getByRole("row").nth(1)).toHaveTextContent("Shared by all projects––");
  expect(page.getByRole("button").elements()).toHaveLength(0);
});
