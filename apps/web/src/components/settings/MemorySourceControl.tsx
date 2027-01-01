import {
  AuthOrchestrationReadScope,
  type EnvironmentId,
  type MemoryId,
  type MemorySpaceId,
  type MessageId,
  type ScopedThreadRef,
} from "@ntpo/contracts";
import * as Option from "effect/Option";
import { useGT } from "gt-react";
import { useState } from "react";
import { memoryEnvironment } from "../../state/memory";
import { useEnvironmentQuery } from "../../state/query";
import { useEnvironmentScope } from "../../state/session";
import { Button } from "../ui/button";

export function MemorySourceControl({
  environmentId,
  memorySpaceId,
  memoryId,
  sourceThread,
  messageIds,
}: {
  environmentId: EnvironmentId;
  memorySpaceId: MemorySpaceId;
  memoryId: MemoryId;
  sourceThread: ScopedThreadRef;
  messageIds: ReadonlyArray<MessageId>;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const canRead = useEnvironmentScope(environmentId, AuthOrchestrationReadScope);
  return (
    <div>
      <p>{gt("Original conversation")}</p>
      <Button size="sm" variant="ghost" disabled={!canRead} onClick={() => setOpen(!open)}>
        {open ? gt("Close original") : gt("Read original")}
      </Button>
      {open && canRead ? (
        <MemorySourcePage
          environmentId={environmentId}
          memorySpaceId={memorySpaceId}
          memoryId={memoryId}
          sourceThread={sourceThread}
          messageIds={messageIds}
        />
      ) : null}
    </div>
  );
}

function MemorySourcePage({
  environmentId,
  memorySpaceId,
  memoryId,
  sourceThread,
  messageIds,
}: {
  environmentId: EnvironmentId;
  memorySpaceId: MemorySpaceId;
  memoryId: MemoryId;
  sourceThread: ScopedThreadRef;
  messageIds: ReadonlyArray<MessageId>;
}) {
  const gt = useGT();
  const [cursor, setCursor] = useState<string | undefined>();
  const query = useEnvironmentQuery(
    memoryEnvironment.readSource({
      environmentId,
      input: {
        memorySpaceId,
        memoryId,
        sourceThread,
        messageIds,
        limit: 40,
        ...(cursor ? { cursor } : {}),
      },
    }),
  );
  const page = query.data ? Option.getOrNull(query.data) : null;
  return (
    <div>
      {query.error ? <p role="alert">{query.error}</p> : null}
      {page ? (
        page.messages.map((message) => (
          <p key={message.messageId} className="whitespace-pre-wrap break-words">
            {message.text}
          </p>
        ))
      ) : (
        <p>{gt("Original unavailable. Check access or reconnect the source environment.")}</p>
      )}
      <Button size="sm" variant="ghost" onClick={query.refresh}>
        {gt("Retry original")}
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={!page?.nextCursor}
        onClick={() => {
          if (page?.nextCursor) setCursor(page.nextCursor);
        }}
      >
        {gt("Next original page")}
      </Button>
    </div>
  );
}
