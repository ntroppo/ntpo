import { expect, it } from "@effect/vitest";

import { advertisesMemoryTools, remoteToolName } from "./remoteToolNames.ts";

it("counts memory tools a remote lists under shipped or canonical names, and nothing else", () => {
  expect(advertisesMemoryTools([{ name: "memory_search" }])).toBe(true);
  expect(advertisesMemoryTools([{ name: "ntpo_memory_search" }])).toBe(true);
  expect(advertisesMemoryTools([{ name: "ntpo_memory_settings_read" }])).toBe(true);
  expect(advertisesMemoryTools([{ name: "ntpo_thread_launch" }, { name: "ntpo_note_read" }])).toBe(
    false,
  );
});

it("sends shipped names to a remote that predates the flip or whose version is unreadable", () => {
  for (const version of [undefined, "0.1.2", "0.1.2-preview.20261024", "0.0.9", "test", ""]) {
    expect(remoteToolName("ntpo_task_read", version), String(version)).toBe("task_status");
    expect(remoteToolName("task_status", version), String(version)).toBe("task_status");
    expect(remoteToolName("ntpo_decision_read", version), String(version)).toBe(
      "ntpo_decision_read",
    );
    expect(remoteToolName("ntpo_thread_send", version), String(version)).toBe("ntpo_thread_send");
  }
});

it("sends canonical names to a remote that answers to them", () => {
  for (const version of ["0.1.3", "0.2.0-preview.1", "1.0.0"]) {
    expect(remoteToolName("task_status", version), version).toBe("ntpo_task_read");
    expect(remoteToolName("ntpo_decision_read", version), version).toBe("ntpo_decision_read");
    expect(remoteToolName("ntpo_call", version), version).toBe("ntpo_call");
  }
  expect(remoteToolName("not_a_registry_tool", "1.0.0")).toBe("not_a_registry_tool");
});
