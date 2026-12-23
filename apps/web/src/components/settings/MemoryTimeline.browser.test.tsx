import { EnvironmentId, MemorySpaceId, type MemoryItem } from "@ntpo/contracts";
import * as Option from "effect/Option";
import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { activeItem, id } from "./MemorySettings.browser.fixtures";
import { MemoryTimeline, type MemoryFilter } from "./MemoryTimeline";
import type { ActiveMemory } from "./memoryTimeline.logic";

type Query = { label: string; input: Record<string, unknown> } | null;
const paper = {
  kind: "project",
  projectKey: { kind: "repository", groupingKey: "github.com/lab/paper" },
} as const;
const state = vi.hoisted(() => ({
  items: [] as MemoryItem[],
  expired: false,
  refresh: vi.fn(),
  save: vi.fn(),
}));

vi.mock("../../state/memory", async () => {
  const { Atom } = await import("effect/reactivity");
  const granted = Atom.make(true);
  const draft = Atom.make<string | undefined>(undefined);
  const query = (label: string) =>
    Object.assign((target: object) => ({ label, ...target }), { reply: () => granted });
  const command = (label: string) => ({ label, permissionAtom: () => granted });
  return {
    memoryEnvironment: {
      overview: query("overview"),
      timeline: query("timeline"),
      history: query("history"),
      read: query("read"),
      upsert: command("upsert"),
      forget: command("forget"),
      move: command("move"),
      projectBindingGet: command("projectBindingGet"),
      draftAtom: () => draft,
    },
  };
});
vi.mock("../../state/query", () => ({
  useEnvironmentQuery: (query: Query) => {
    const { scope, savedBy, query: words } = query?.input ?? {};
    const data =
      query?.label === "overview"
        ? Option.some({
            rows:
              state.items.length === 0
                ? []
                : [
                    {
                      scope: paper,
                      environmentId: "laptop",
                      count: 1,
                      lastSavedAtUtc: "2026-10-15T00:00:00.000Z",
                    },
                  ],
          })
        : query?.label === "timeline" && !state.expired
          ? Option.some({
              items: state.items.filter(
                (item) =>
                  item.status === "active" &&
                  (!scope || JSON.stringify(item.scope) === JSON.stringify(scope)) &&
                  (!savedBy || item.revision.provenance.environmentId === savedBy) &&
                  (!words || item.payload.text.includes(String(words))),
              ),
              nextCursor: null,
            })
          : Option.none();
    return { data, error: null, isPending: false, refresh: state.refresh };
  },
}));
vi.mock("../../state/use-atom-command", () => ({ useAtomCommand: () => state.save }));
vi.mock("../../hooks/useSettings", async (original) => ({
  ...(await original<typeof import("../../hooks/useSettings")>()),
  useClientSettings: () => "locale",
}));
vi.mock("../../state/environments", async (original) => ({
  ...(await original<typeof import("../../state/environments")>()),
  useEnvironments: () => ({
    environments: [
      { environmentId: "spark", label: "Spark" },
      { environmentId: "laptop", label: "Laptop" },
    ],
  }),
  useEnvironment: () => null,
}));
vi.mock("../../state/entities", async (original) => ({
  ...(await original<typeof import("../../state/entities")>()),
  useProjects: () => [
    { title: "Paper", repositoryIdentity: { canonicalKey: "github.com/lab/paper" } },
  ],
}));

function memory(n: number, text: string, from: string, scope: ActiveMemory["scope"]): MemoryItem {
  const active = activeItem as ActiveMemory;
  return {
    ...active,
    memoryId: id(n) as never,
    scope,
    payload: { ...active.payload, text },
    revision: {
      ...active.revision,
      scope,
      provenance: { environmentId: EnvironmentId.make(from) },
      createdAtUtc: new Date(2026, 9, 15, 9).toISOString(),
    },
  };
}

function setup({ expired = false } = {}) {
  state.items = [
    memory(31, "Two decimals in tables\nAlso in the appendix.", "spark", { kind: "user" }),
    memory(32, "Figures use one color", "laptop", paper as never),
  ];
  state.expired = expired;
  state.refresh.mockReset();
  state.save.mockReset();
}

function Records() {
  const [filter, setFilter] = useState<MemoryFilter>({ scope: null, environmentId: null });
  const [adding, setAdding] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setAdding(true)}>
        Add
      </button>
      <MemoryTimeline
        environmentId={EnvironmentId.make("spark")}
        memorySpaceId={MemorySpaceId.make(id(1))}
        filter={filter}
        origin={undefined}
        canWrite
        canMove
        adding={adding}
        onAddingChange={setAdding}
        onFilterChange={setFilter}
        onClearOrigin={vi.fn()}
        onOpenDetails={vi.fn()}
        onNotice={vi.fn()}
      />
    </>
  );
}

const tables = () => page.getByRole("button", { name: /^Two decimals in tables/ });
const figures = () => page.getByRole("button", { name: /^Figures use one color/ });

it("shows when, where and how each memory was saved, and opens one in place", async () => {
  setup();
  using _now = vi.spyOn(Date, "now").mockReturnValue(new Date(2026, 9, 15, 12).getTime());
  await using _screen = await render(<Records />);
  await expect.element(page.getByRole("heading", { name: "Today" })).toBeVisible();
  await expect.element(tables()).toMatchTextContent("Spark · Added by youShared by all");
  await expect.element(figures()).toMatchTextContent("Laptop · Added by youPaper");
  await tables().click();
  await expect.element(page.getByText("Also in the appendix.")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Edit memory" })).toBeVisible();
  await tables().click();
  await expect.element(page.getByText("Also in the appendix.")).not.toBeInTheDocument();
});

it("filters while typing and by device, without a search button", async () => {
  setup();
  await using _screen = await render(<Records />);
  const search = page.getByRole("searchbox", { name: "Search memories" });
  await userEvent.type(search, "Figures");
  await expect.element(tables()).not.toBeInTheDocument();
  await expect.element(figures()).toBeVisible();
  await userEvent.clear(search);
  await expect.element(tables()).toBeVisible();
  await page.getByRole("combobox", { name: "Device" }).click();
  await page.getByRole("option", { name: "Laptop" }).click();
  await expect.element(tables()).not.toBeInTheDocument();
  await userEvent.type(search, "nothing like this");
  await expect.element(page.getByText("No memories found")).toBeVisible();
});

it("asks for a memory in a dialog that says where it goes", async () => {
  setup();
  await using _screen = await render(<Records />);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add a memory" });
  await expect.element(dialog.getByRole("textbox", { name: "Memory text" })).toBeVisible();
  await expect
    .element(dialog.getByRole("combobox", { name: "Where to keep it" }))
    .toHaveTextContent("Keep in: Shared by all projects");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect.element(dialog).not.toBeInTheDocument();
});

it("offers the records again once their text is hidden", async () => {
  setup({ expired: true });
  await using _screen = await render(<Records />);
  await page.getByRole("button", { name: "Show again" }).click();
  expect(state.refresh).toHaveBeenCalledTimes(1);
});

it("offers search only once something is saved", async () => {
  setup();
  const search = page.getByRole("searchbox", { name: "Search memories" });
  {
    await using _screen = await render(<Records />);
    await expect.element(search).toBeVisible();
  }
  state.items = [];
  await using _screen = await render(<Records />);
  await expect.element(page.getByText("No memories yet.")).toBeVisible();
  await expect.element(search).not.toBeInTheDocument();
});
