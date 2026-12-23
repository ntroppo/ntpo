import type { MemoryItem } from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";
import { activeItem, item as heldItem } from "./MemorySettings.browser.fixtures";
import {
  groupMemoryDays,
  memoryDayLabel,
  memorySource,
  splitMemoryText,
  type ActiveMemory,
} from "./memoryTimeline.logic";

const active = activeItem as ActiveMemory;
const words = { today: "Today", yesterday: "Yesterday" };
const local = (day: number, hour: number) => new Date(2026, 9, day, hour);

function savedAt(at: Date): MemoryItem {
  return { ...active, revision: { ...active.revision, createdAtUtc: at.toISOString() } };
}

describe("memory records by day", () => {
  it("splits on the local day and keeps memories on hold apart", () => {
    const groups = groupMemoryDays([
      heldItem,
      savedAt(local(15, 1)),
      savedAt(local(15, 0)),
      savedAt(local(14, 23)),
    ]);
    expect(groups.map(({ at, items }) => [at === null, items.length])).toEqual([
      [true, 1],
      [false, 2],
      [false, 1],
    ]);
  });

  it("names today and yesterday, and adds the year only for other years", () => {
    const now = local(15, 1).getTime();
    const label = (at: Date) => memoryDayLabel(at.toISOString(), "en", words, now);
    expect(label(local(15, 0))).toBe("Today");
    expect(label(local(14, 23))).toBe("Yesterday");
    expect(label(local(2, 9))).toBe("October 2");
    expect(label(new Date(2025, 9, 2))).toBe("October 2, 2025");
  });
});

describe("how a memory was saved", () => {
  const from = (
    provenance: Partial<ActiveMemory["revision"]["provenance"]>,
    origin: ActiveMemory["payload"]["evidence"][number]["origin"],
  ) =>
    memorySource({
      ...active,
      payload: { ...active.payload, evidence: [{ origin, messageIds: [] }] },
      revision: {
        ...active.revision,
        provenance: { ...active.revision.provenance, ...provenance },
      },
    });

  it("tells a person's note, an agent's, a summary and an import apart", () => {
    const sourceThread = { environmentId: "remote-owner", threadId: "thread" } as never;
    expect(from({}, "user")).toEqual({ kind: "person" });
    expect(from({}, "model")).toEqual({ kind: "agent" });
    expect(from({ sourceThread, provider: "codex" as never }, "thread")).toEqual({
      kind: "summary",
      provider: "Codex",
    });
    expect(from({ importSource: { format: "claude" } as never }, "import")).toEqual({
      kind: "import",
      provider: "Claude",
    });
  });
});

it("uses the first line as the title", () => {
  expect(splitMemoryText("\nTitle \n\nBody\nmore\n")).toEqual({
    title: "Title",
    rest: "Body\nmore",
  });
});
