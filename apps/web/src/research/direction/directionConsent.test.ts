import { ResearchError, type OrchestrationMessageContext } from "@ntpo/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  createFakeResearch,
  directionPreviewFixture,
  ok,
  PROJECT_ID,
  SHA_A,
  SHA_B,
} from "../fixtures.testkit";
import {
  type DirectionConfirm,
  type DispatchResult,
  sendWithDirection,
  withDirectionProof,
} from "./directionConsent";

const refusal = (reason: "revision_conflict" | "confirmation_required" | "invalid") => ({
  _tag: "OrchestrationDispatchCommandError",
  cause: new ResearchError({ reason, message: reason }),
});

function dispatcher(results: Array<DispatchResult<string>>) {
  const contexts: OrchestrationMessageContext[] = [];
  const dispatch = async (context: OrchestrationMessageContext) => {
    contexts.push(context);
    return results.shift() ?? { ok: true as const, value: "sent" };
  };
  return { contexts, dispatch };
}

describe("per-send direction consent", () => {
  it("attaches zero proof and asks nothing when the project has direction off", async () => {
    const fake = createFakeResearch({
      directionContextPreview: () => ok(directionPreviewFixture({ enabled: false })),
    });
    const confirm = vi.fn<DirectionConfirm>(async () => true);
    const send = dispatcher([]);
    const outcome = await sendWithDirection({
      calls: fake.calls,
      projectId: PROJECT_ID,
      context: { version: 1, records: [], expectedDirectionSha256: SHA_B },
      confirm,
      dispatch: send.dispatch,
    });
    expect(outcome).toEqual({ status: "sent", value: "sent", directionSha256: null });
    expect(confirm).not.toHaveBeenCalled();
    expect(send.contexts).toEqual([{ version: 1, records: [] }]);
    expect("expectedDirectionSha256" in send.contexts[0]!).toBe(false);
  });

  it("shows the exact payload, then sends its digest as the proof", async () => {
    const preview = directionPreviewFixture({ enabled: true });
    const fake = createFakeResearch({ directionContextPreview: () => ok(preview) });
    const confirm = vi.fn<DirectionConfirm>(async () => true);
    const send = dispatcher([]);
    const outcome = await sendWithDirection({
      calls: fake.calls,
      projectId: PROJECT_ID,
      context: undefined,
      confirm,
      dispatch: send.dispatch,
    });
    expect(confirm).toHaveBeenCalledWith(preview, "confirm");
    expect(send.contexts).toEqual([{ version: 1, records: [], expectedDirectionSha256: SHA_A }]);
    expect(outcome).toMatchObject({ status: "sent", directionSha256: SHA_A });
  });

  it("sends nothing when the person declines the payload", async () => {
    const fake = createFakeResearch({
      directionContextPreview: () => ok(directionPreviewFixture()),
    });
    const send = dispatcher([]);
    const outcome = await sendWithDirection({
      calls: fake.calls,
      projectId: PROJECT_ID,
      context: null,
      confirm: async () => false,
      dispatch: send.dispatch,
    });
    expect(outcome).toEqual({ status: "cancelled" });
    expect(send.contexts).toEqual([]);
  });

  it("refreshes the preview and asks again when the digest went stale", async () => {
    const previews = [
      directionPreviewFixture({ compassRevision: 3 }),
      directionPreviewFixture({
        compassRevision: 4,
        payload: {
          format: "ntpo-direction-v1",
          text: "NTPO_DIRECTION_V1\n{}\n",
          byteLength: 21,
          sha256: SHA_B,
        },
      }),
    ];
    const fake = createFakeResearch({ directionContextPreview: () => ok(previews.shift()!) });
    const confirm = vi.fn<DirectionConfirm>(async () => true);
    const send = dispatcher([{ ok: false, error: refusal("revision_conflict") }]);
    const outcome = await sendWithDirection({
      calls: fake.calls,
      projectId: PROJECT_ID,
      context: { version: 1, records: [] },
      confirm,
      dispatch: send.dispatch,
    });
    expect(confirm.mock.calls.map((call) => call[1])).toEqual(["confirm", "stale"]);
    expect(send.contexts.map((context) => context.expectedDirectionSha256)).toEqual([SHA_A, SHA_B]);
    expect(outcome).toMatchObject({ status: "sent", directionSha256: SHA_B });
  });

  it("shows the preview again when the server says the proof is missing", async () => {
    const fake = createFakeResearch({
      directionContextPreview: () => ok(directionPreviewFixture()),
    });
    const confirm = vi.fn<DirectionConfirm>(async () => true);
    const send = dispatcher([{ ok: false, error: refusal("confirmation_required") }]);
    await sendWithDirection({
      calls: fake.calls,
      projectId: PROJECT_ID,
      context: null,
      confirm,
      dispatch: send.dispatch,
    });
    expect(confirm.mock.calls.map((call) => call[1])).toEqual(["confirm", "confirm"]);
    expect(fake.inputsOf("directionContextPreview")).toHaveLength(2);
  });

  it("does not retry other refusals", async () => {
    const fake = createFakeResearch({
      directionContextPreview: () => ok(directionPreviewFixture()),
    });
    const send = dispatcher([{ ok: false, error: refusal("invalid") }]);
    const outcome = await sendWithDirection({
      calls: fake.calls,
      projectId: PROJECT_ID,
      context: null,
      confirm: async () => true,
      dispatch: send.dispatch,
    });
    expect(outcome.status).toBe("dispatch_failed");
    expect(send.contexts).toHaveLength(1);
  });

  it("applies the same proof rules to an initial thread message and a queued edit", () => {
    const record = { contextId: "ctx-1", type: "unknown" } as never;
    const initial = withDirectionProof(undefined, SHA_A);
    const queuedEdit = withDirectionProof(
      { version: 1, records: [record], expectedDirectionSha256: SHA_B },
      SHA_A,
    );
    const disabledEdit = withDirectionProof(
      { version: 1, records: [record], expectedDirectionSha256: SHA_B },
      null,
    );
    expect(initial).toEqual({ version: 1, records: [], expectedDirectionSha256: SHA_A });
    expect(queuedEdit).toEqual({ version: 1, records: [record], expectedDirectionSha256: SHA_A });
    expect(disabledEdit).toEqual({ version: 1, records: [record] });
  });
});
