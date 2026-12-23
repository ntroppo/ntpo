import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  MemoryOperationId,
  type EnvironmentId,
  type MemoryId,
  type MemoryScope,
  type MemorySpaceId,
} from "@ntpo/contracts";
import {
  memoryMoveOutcomeMessage,
  memoryMoveRows,
  submitMemoryMoves,
  type MemoryMoveAttempts,
  type MemoryMoveCandidate,
} from "@ntpo/client-runtime/memory-browsing";
import * as Option from "effect/Option";
import { useGT } from "gt-react";
import { useContext, useState } from "react";
import { randomUUID } from "../../lib/utils";
import { memoryEnvironment } from "../../state/memory";
import { useEnvironmentQuery } from "../../state/query";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { MemoryBodyGapNotice, MemoryEditor, useMemoryEditSession } from "./MemoryEditor";
import { MemoryPlacePicker } from "./MemoryPlacePicker";
import { useMemoryStatusLabel } from "./useMemoryStatusLabel";

export type MemoryDialog =
  | { readonly kind: "add" }
  | { readonly kind: "edit"; readonly memoryId: MemoryId }
  | { readonly kind: "move"; readonly candidate: MemoryMoveCandidate };

type Place = { readonly environmentId: EnvironmentId; readonly memorySpaceId: MemorySpaceId };

/** The dialogs live beside the list, so text being typed outlasts the list's one-minute hiding. */
export function MemoryDialogs({
  dialog,
  addScope,
  onClose,
  ...place
}: Place & {
  dialog: MemoryDialog | null;
  /** The project a new memory starts in. */
  addScope: MemoryScope;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={dialog !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup className="max-w-md">
        {dialog?.kind === "add" ? (
          <AddMemory {...place} initial={addScope} onClose={onClose} />
        ) : dialog?.kind === "edit" ? (
          <EditMemory {...place} memoryId={dialog.memoryId} onClose={onClose} />
        ) : dialog?.kind === "move" ? (
          <MoveMemory {...place} candidate={dialog.candidate} onClose={onClose} />
        ) : null}
      </DialogPopup>
    </Dialog>
  );
}

function AddMemory({
  initial,
  onClose,
  ...place
}: Place & {
  initial: MemoryScope;
  onClose: () => void;
}) {
  const gt = useGT();
  const [scope, setScope] = useState<MemoryScope | null>(initial);
  return (
    <>
      <DialogHeader>
        <DialogTitle>{gt("Add a memory")}</DialogTitle>
      </DialogHeader>
      <DialogPanel>
        <MemoryEditor
          {...place}
          scope={scope ?? initial}
          saveDisabled={scope === null}
          renderScopeControl={(locked) => (
            <MemoryPlacePicker {...place} scope={scope} disabled={locked} onChange={setScope} />
          )}
          onClose={onClose}
        />
      </DialogPanel>
    </>
  );
}

function EditMemory({
  memoryId,
  onClose,
  ...place
}: Place & {
  memoryId: MemoryId;
  onClose: () => void;
}) {
  const gt = useGT();
  const statusLabel = useMemoryStatusLabel();
  const { environmentId, memorySpaceId } = place;
  const canWrite = useAtomValue(memoryEnvironment.upsert.permissionAtom(environmentId));
  const read = useEnvironmentQuery(
    memoryEnvironment.read({ environmentId, input: { memorySpaceId, memoryId } }),
  );
  const item = read.data ? Option.getOrNull(read.data) : null;
  const edit = useMemoryEditSession({
    ...place,
    memoryId,
    item,
    canWrite,
    refresh: read.refresh,
  });
  // Opening the dialog starts the edit; an edit that closed itself waits for the person.
  const [starting, setStarting] = useState(true);
  if (starting && item?.status === "active" && edit.ownRequest !== "pending") {
    setStarting(false);
    edit.begin(item);
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>{gt("Edit memory")}</DialogTitle>
      </DialogHeader>
      <DialogPanel>
        {edit.notice ? <p role="status">{statusLabel(edit.notice)}</p> : null}
        {read.error ? <p role="alert">{read.error}</p> : null}
        {edit.start ? (
          <MemoryEditor
            key={edit.start.revisionId}
            {...place}
            start={edit.start}
            seedText={item?.status === "active" ? item.payload.text : undefined}
            renderScopeControl={() => null}
            {...edit.editorEvents}
            onReviewLatest={() => {
              edit.reviewLatest();
              setStarting(true);
            }}
            onClose={onClose}
          />
        ) : item ? (
          item.status === "active" ? (
            <Button size="sm" variant="outline" onClick={() => edit.begin(item)}>
              {gt("Edit again")}
            </Button>
          ) : (
            <p role="status">{gt("This memory can no longer be edited.")}</p>
          )
        ) : edit.seenBody ? (
          <MemoryBodyGapNotice session={edit} />
        ) : (
          <p role="status">{gt("Loading memories")}</p>
        )}
      </DialogPanel>
    </>
  );
}

function MoveMemory({
  candidate,
  onClose,
  ...place
}: Place & { candidate: MemoryMoveCandidate; onClose: () => void }) {
  const gt = useGT();
  const statusLabel = useMemoryStatusLabel();
  const registry = useContext(RegistryContext);
  const permission = memoryEnvironment.move.permissionAtom(place.environmentId);
  const allowed = useAtomValue(permission);
  const move = useAtomCommand(memoryEnvironment.move, {
    reportFailure: false,
    reportDefect: false,
  });
  const [scope, setScope] = useState<MemoryScope | null>(candidate.fromScope);
  const [busy, setBusy] = useState(false);
  const [attempts, setAttempts] = useState<MemoryMoveAttempts>(() => new Map());
  const rows = memoryMoveRows(place.environmentId, [candidate], scope ?? undefined, attempts);
  const outcome = rows[0]?.outcome;
  async function submit() {
    if (busy || !rows.length) return;
    setBusy(true);
    const send = (sent: typeof rows) =>
      submitMemoryMoves(
        sent,
        () => MemoryOperationId.make(randomUUID()),
        (input) => move({ environmentId: place.environmentId, input }),
        () => registry.get(permission),
        // The server compares the revision this candidate was read at.
        () => true,
      );
    let result = await send(rows);
    // The hub often applies a move just after the first reply; asking again confirms the same one.
    if (result.attempts.get(candidate.memoryId)?.outcome.status === "uncertain")
      result = await send(
        memoryMoveRows(place.environmentId, [candidate], scope ?? undefined, result.attempts),
      );
    setBusy(false);
    setAttempts(result.attempts);
    if (result.allMoved) onClose();
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>{gt("Move memory")}</DialogTitle>
      </DialogHeader>
      <DialogPanel>
        <MemoryPlacePicker
          {...place}
          scope={candidate.fromScope}
          disabled={busy}
          onChange={setScope}
        />
        {outcome ? <p role="status">{statusLabel(memoryMoveOutcomeMessage(outcome))}</p> : null}
      </DialogPanel>
      <DialogFooter>
        <Button variant="outline" disabled={busy} onClick={onClose}>
          {gt("Cancel")}
        </Button>
        <Button
          disabled={!allowed || busy || !rows.length || outcome?.status === "stale"}
          onClick={() => void submit()}
        >
          {gt("Move")}
        </Button>
      </DialogFooter>
    </>
  );
}
