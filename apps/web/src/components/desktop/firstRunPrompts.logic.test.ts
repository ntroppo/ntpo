import { DEFAULT_CLIENT_SETTINGS } from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";

import { foldLegacyFirstRunPrompt } from "./firstRunPrompts.logic";

const pending = { computerUse: "pending", ntpoclaw: "pending" } as const;

describe("foldLegacyFirstRunPrompt", () => {
  it("keeps an earlier computer-use answer and drops the old key", () => {
    const enabled = foldLegacyFirstRunPrompt({
      ...DEFAULT_CLIENT_SETTINGS,
      computerUsePrompt: "enabled",
    });
    expect(enabled.firstRunPrompts.computerUse).toBe("answered");
    expect("computerUsePrompt" in enabled).toBe(false);
    expect(
      foldLegacyFirstRunPrompt({ ...DEFAULT_CLIENT_SETTINGS, computerUsePrompt: "later" })
        .firstRunPrompts.computerUse,
    ).toBe("later");
    expect(
      foldLegacyFirstRunPrompt({ ...DEFAULT_CLIENT_SETTINGS, computerUsePrompt: "pending" })
        .firstRunPrompts,
    ).toEqual(pending);
  });

  it("never overwrites an answer already in the record", () => {
    const folded = foldLegacyFirstRunPrompt({
      ...DEFAULT_CLIENT_SETTINGS,
      firstRunPrompts: { ...pending, computerUse: "later" },
      computerUsePrompt: "enabled",
    });
    expect(folded.firstRunPrompts.computerUse).toBe("later");
  });
});
