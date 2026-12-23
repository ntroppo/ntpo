import * as M from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import type { CoreReads } from "./CoreReads.ts";
import { decodeMemoryId, encodeSearchItem, scopeKey, stored } from "./StoreCodecs.ts";
import type { StoreKernel } from "./StoreKernel.ts";
import { MemoryStoreConflict } from "./StoreModel.ts";

// Sorts after every ISO timestamp, so held memories, which carry no time, come first.
const HELD = "held";
const CURSOR = /^(held|\d{4}-[0-9T:.Z-]{1,40})\|([0-9a-f-]{36})$/;

export const makeTimeline = (
  { sql }: Pick<StoreKernel, "sql">,
  { readItem }: Pick<CoreReads, "readItem">,
) =>
  Effect.fn("MemoryStore.timeline")(function* (input: M.MemoryTimelineInput) {
    const [, at, memoryId] = CURSOR.exec(input.cursor ?? "") ?? [];
    const after = at && memoryId ? { at, memoryId } : null;
    if (input.cursor !== undefined && !after)
      return yield* new MemoryStoreConflict({ code: "invalid_cursor" });
    const query = input.query?.normalize("NFC").trim();
    const rows = yield* stored(
      "timeline",
      sql<{ memory_id: string; at: string }>`WITH entries AS (
        SELECT memory_id,coalesce(json_extract(item_json,'$.revision.createdAtUtc'),json_extract(item_json,'$.tombstone.deletedAtUtc'),${HELD}) AS at
        FROM memory_items
        WHERE space=${input.memorySpaceId}
          ${input.scope ? sql`AND scope_key=${scopeKey(input.scope)}` : input.origin ? sql`` : sql`AND scope_key NOT LIKE 'thread:%'`}
          ${input.savedBy ? sql`AND coalesce(json_extract(item_json,'$.revision.provenance.environmentId'),json_extract(item_json,'$.tombstone.deletingEnvironmentId'))=${input.savedBy}` : sql``}
          ${input.origin ? sql`AND memory_id IN (SELECT memory_id FROM memory_origins WHERE space=${input.memorySpaceId} AND environment_id=${input.origin.environmentId} AND thread_id=${input.origin.threadId})` : sql``}
          ${query ? sql`AND status='active' AND EXISTS(SELECT 1 FROM memory_payloads p WHERE p.space=memory_items.space AND p.payload_ref=memory_items.payload_ref AND instr(lower(json_extract(p.body_json,'$.text')),lower(${query}))>0)` : sql``}
      ) SELECT memory_id,at FROM entries
        ${after ? sql`WHERE (at,memory_id)<(${after.at},${after.memoryId})` : sql``}
        ORDER BY at DESC,memory_id DESC LIMIT ${input.limit + 1}`,
    );
    const items: M.MemoryItem[] = [];
    let nextCursor: string | null = null;
    let last: string | null = null;
    let bytes = 2048; // The envelope around the items.
    for (const row of rows) {
      const id = yield* stored("item-id", decodeMemoryId(row.memory_id));
      const read = yield* readItem(input.memorySpaceId, id);
      if (!read) continue;
      const { item } = read;
      const encoded = yield* stored("timeline-item-codec", encodeSearchItem(item));
      bytes += new TextEncoder().encode(encoded).length + 1;
      if (items.length === input.limit || (last && bytes > M.MEMORY_PAGE_MAX_UTF8_BYTES)) {
        nextCursor = last;
        break;
      }
      items.push(item);
      last = `${row.at}|${row.memory_id}`;
    }
    return { items, nextCursor };
  });
