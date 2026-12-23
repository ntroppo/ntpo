import { describe, expect, it } from "vite-plus/test";

import { deriveAvailableInstanceId } from "./providerInstanceIds.ts";

describe("deriveAvailableInstanceId", () => {
  it("derives a collision-free instance id without exceeding the slug limit", () => {
    const derive = (label: string) => `claudeAgent_${label}`;
    const existing = new Set(["claudeAgent_gemini", "claudeAgent_gemini_2"]);

    expect(deriveAvailableInstanceId(derive, "gemini", existing)).toBe("claudeAgent_gemini_3");

    const longBase = `claudeAgent_${"a".repeat(48)}`;
    expect(deriveAvailableInstanceId(() => longBase, "ignored", new Set([longBase]))).toHaveLength(
      62,
    );
  });
});
