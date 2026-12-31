import { expect, it } from "@effect/vitest";
import { MemorySpaceId } from "@ntpo/contracts";
import { ContextLedger, memoryContextSignature } from "./contextLedger.ts";
import { packMemoryContext } from "./memoryContext.ts";

it("identifies the delivered frame independently of projection progress", () => {
  const input = {
    memorySpaceId: MemorySpaceId.make("00000000-0000-4000-8000-000000000001"),
    projectionWatermark: 1,
    items: [],
  };
  const signature = memoryContextSignature(packMemoryContext(input));
  expect(signature).not.toBeNull();
  expect(memoryContextSignature(undefined)).toBeNull();
  expect(memoryContextSignature(packMemoryContext({ ...input, projectionWatermark: 2 }))).toBe(
    signature,
  );
  expect(memoryContextSignature(packMemoryContext({ ...input, hasMore: true }))).not.toBe(
    signature,
  );
});

it("isolates slots by session and invalidates pending confirmations when history resets", () => {
  const ledger = new ContextLedger();
  expect(ledger.shouldDeliver("a", "memory", null)).toBe(false);
  expect(ledger.shouldDeliver("a", "memory", "one")).toBe(true);
  ledger.markDelivered("a", "memory", "one");
  ledger.markDelivered("a", "info", "one");
  ledger.markDelivered("b", "memory", "two");
  expect(ledger.shouldDeliver("a", "memory", "one")).toBe(false);
  expect(ledger.shouldDeliver("a", "memory", "two")).toBe(true);
  ledger.clearKey("a", "memory");
  expect(ledger.shouldDeliver("a", "memory", "one")).toBe(true);
  expect(ledger.shouldDeliver("a", "info", "one")).toBe(false);
  const previous = ledger.beginDelivery("a");
  const current = ledger.beginDelivery("a");
  expect(previous()).toBe(false);
  expect(current()).toBe(true);
  ledger.reset("a");
  expect(current()).toBe(false);
  expect(ledger.shouldDeliver("a", "info", "one")).toBe(true);
  expect(ledger.shouldDeliver("b", "memory", "two")).toBe(false);
});
