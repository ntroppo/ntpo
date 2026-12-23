import { assert, it } from "@effect/vitest";
import { ProjectId } from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as ChannelBotMembers from "./ChannelBotMembers.ts";
import * as ChannelLedger from "./ChannelLedger.ts";
import { makeHarness, owner, ownerId, projectId, setupBot } from "./testkit/ChannelHarness.ts";

it.effect("binds a new bot session to its selected project and never drifts on retry", () => {
  const harness = makeHarness();
  return Effect.gen(function* () {
    yield* setupBot;
    const members = yield* ChannelBotMembers.ChannelBotMembers;
    const ledger = yield* ChannelLedger.ChannelLedger;
    const input = {
      clientRequestId: "create-location",
      name: "Workspace bot",
      avatar: null,
      purpose: "",
      defaultModelSelection: null,
      defaultProjectId: projectId,
    };
    const bot = yield* members.create(input, owner);
    assert.strictEqual(bot.defaultProjectId, projectId);
    assert.strictEqual((yield* ledger.getBotById(ownerId, bot.botId))?.bot.projectId, projectId);
    assert.strictEqual(
      harness.world.launches.find((l) => l.threadId === bot.sessionThreadId)?.projectId,
      projectId,
    );
    assert.strictEqual((yield* members.create(input, owner)).botId, bot.botId);
    const other = { ...input, defaultProjectId: ProjectId.make("unavailable") };
    assert.strictEqual((yield* Effect.flip(members.create(other, owner))).reason, "invalid_input");
    assert.strictEqual(
      (yield* Effect.flip(
        members.create({ ...other, clientRequestId: "missing", name: "Missing" }, owner),
      )).reason,
      "not_found",
    );
    assert.isFalse((yield* members.list({}, owner)).some((b) => b.name === "Missing"));
  }).pipe(Effect.provide(harness.layer));
});
