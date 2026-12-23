import { NTPO_CHECKPOINT_REFS_PREFIX } from "@ntpo/contracts/legacyT3Names";
import * as Base64Url from "effect/encoding/Base64Url";
import { CheckpointRef, type ThreadId } from "@ntpo/contracts";

const CHECKPOINT_REFS_PREFIX = NTPO_CHECKPOINT_REFS_PREFIX;

export function checkpointRefForThreadTurn(threadId: ThreadId, turnCount: number): CheckpointRef {
  return CheckpointRef.make(
    `${CHECKPOINT_REFS_PREFIX}/${Base64Url.encode(threadId)}/turn/${turnCount}`,
  );
}
