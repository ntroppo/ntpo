import { ProjectId } from "@ntpo/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import { createFakeResearch, directionPreviewFixture, ok, SHA_A, SHA_B } from "../fixtures.testkit";
import {
  answerDirectionConsent,
  confirmDirectionProof,
  currentDirectionConsent,
} from "./consentHost";

describe("composer direction consent", () => {
  it("sends no proof and asks nothing while the project's direction is off", async () => {
    const fake = createFakeResearch({
      directionContextPreview: () => ok(directionPreviewFixture({ enabled: false })),
    });
    expect(await confirmDirectionProof(fake.calls, ProjectId.make("p-off"))).toBeNull();
  });

  it("returns the digest after consent and asks again as changed when the revision moved", async () => {
    const projectId = ProjectId.make("p-on");
    const previews = [
      directionPreviewFixture({ compassRevision: 3 }),
      directionPreviewFixture({ compassRevision: 3 }),
      directionPreviewFixture({
        compassRevision: 4,
        payload: { format: "ntpo-direction-v1", text: "x\n", byteLength: 2, sha256: SHA_B },
      }),
    ];
    const fake = createFakeResearch({ directionContextPreview: () => ok(previews.shift()!) });
    const first = confirmDirectionProof(fake.calls, projectId);
    await vi.waitFor(() => expect(currentDirectionConsent()?.mode).toBe("confirm"));
    answerDirectionConsent(true);
    expect(await first).toBe(SHA_A);
    expect(await confirmDirectionProof(fake.calls, projectId)).toBe(SHA_A);
    expect(currentDirectionConsent()).toBeNull();
    const second = confirmDirectionProof(fake.calls, projectId);
    await vi.waitFor(() => expect(currentDirectionConsent()?.mode).toBe("stale"));
    expect(currentDirectionConsent()?.preview.payload.sha256).toBe(SHA_B);
    answerDirectionConsent(false);
    expect(await second).toBe(false);
  });
});
