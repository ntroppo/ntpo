import { ProjectId, type OrchestrationMessageContext } from "@ntpo/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import { createFakeResearch, directionPreviewFixture, ok, SHA_A } from "../fixtures.testkit";
import {
  answerDirectionConsent,
  confirmDirectionProof,
  currentDirectionConsent,
} from "./consentHost";
import { directedFollowUpContext } from "./planFollowUpDirection";

const replyContext = {
  version: 1,
  records: [],
} satisfies OrchestrationMessageContext;

describe("plan follow-up direction consent", () => {
  it("attaches the confirmed direction digest to an opted-in plan follow-up", async () => {
    const fake = createFakeResearch({
      directionContextPreview: () => ok(directionPreviewFixture({ compassRevision: 3 })),
    });
    const pending = directedFollowUpContext(
      replyContext,
      confirmDirectionProof(fake.calls, ProjectId.make("p-plan-on")),
    );
    await vi.waitFor(() => expect(currentDirectionConsent()?.mode).toBe("confirm"));
    answerDirectionConsent(true);
    expect(await pending).toEqual({ ...replyContext, expectedDirectionSha256: SHA_A });
  });

  it("creates a context for a bare follow-up and keeps it unchanged while direction is off", async () => {
    const on = createFakeResearch({
      directionContextPreview: () => ok(directionPreviewFixture({ compassRevision: 3 })),
    });
    const bare = directedFollowUpContext(
      undefined,
      confirmDirectionProof(on.calls, ProjectId.make("p-plan-bare")),
    );
    await vi.waitFor(() => expect(currentDirectionConsent()?.mode).toBe("confirm"));
    answerDirectionConsent(true);
    expect(await bare).toEqual({ version: 1, records: [], expectedDirectionSha256: SHA_A });

    const off = createFakeResearch({
      directionContextPreview: () => ok(directionPreviewFixture({ enabled: false })),
    });
    expect(
      await directedFollowUpContext(
        replyContext,
        confirmDirectionProof(off.calls, ProjectId.make("p-plan-off")),
      ),
    ).toBe(replyContext);
  });

  it("stops the follow-up when the person declines the direction", async () => {
    const fake = createFakeResearch({
      directionContextPreview: () => ok(directionPreviewFixture({ compassRevision: 3 })),
    });
    const pending = directedFollowUpContext(
      replyContext,
      confirmDirectionProof(fake.calls, ProjectId.make("p-plan-declined")),
    );
    await vi.waitFor(() => expect(currentDirectionConsent()?.mode).toBe("confirm"));
    answerDirectionConsent(false);
    expect(await pending).toBe(false);
  });
});
