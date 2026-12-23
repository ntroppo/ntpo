import type { EnvironmentId, MemoryId, MemoryItem } from "@ntpo/contracts";
import {
  memoryMoveCandidate,
  type MemoryMoveCandidate,
} from "@ntpo/client-runtime/memory-browsing";
import { presentMemoryItem } from "@ntpo/client-runtime/memory-presentation";
import * as Option from "effect/Option";
import { useGT, useLocale } from "gt-react";
import { useClientSettings } from "../../hooks/useSettings";
import { memoryEnvironment } from "../../state/memory";
import { useEnvironmentQuery } from "../../state/query";
import { formatShortTimestamp } from "../../timestampFormat";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { MemoryForgetControl } from "./MemoryForgetControl";
import { useDeviceName, useScopeTitle } from "./MemoryOverview";
import {
  memoryDayLabel,
  memoryRecordTime,
  memorySource,
  splitMemoryText,
  type ActiveMemory,
} from "./memoryTimeline.logic";
import { useMemoryStatusLabel } from "./useMemoryStatusLabel";

function useSourceLabel() {
  const gt = useGT();
  return (item: ActiveMemory) => {
    const source = memorySource(item);
    switch (source.kind) {
      case "person":
        return gt("Added by you");
      case "agent":
        return gt("Saved by an agent");
      case "conversation":
        return gt("Saved in a conversation");
      case "summary":
        return gt("Conversation summary ({provider})", { provider: source.provider });
      case "import":
        return source.provider
          ? gt("Imported from {provider}", { provider: source.provider })
          : gt("Imported");
    }
  };
}

export function MemoryTimelineRow({
  environmentId,
  item,
  open,
  onOpenChange,
  canWrite,
  canMove,
  onEdit,
  onMove,
  onOpenDetails,
  onNotice,
}: {
  environmentId: EnvironmentId;
  item: MemoryItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canWrite: boolean;
  canMove: boolean;
  onEdit: (memoryId: MemoryId) => void;
  onMove: (candidate: MemoryMoveCandidate) => void;
  onOpenDetails: (memoryId: MemoryId) => void;
  onNotice: (message: string | null) => void;
}) {
  const gt = useGT();
  const statusLabel = useMemoryStatusLabel();
  const deviceName = useDeviceName();
  const scopeTitle = useScopeTitle();
  const sourceLabel = useSourceLabel();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const at = memoryRecordTime(item);
  const time = at ? formatShortTimestamp(at, timestampFormat) : null;
  if (item.status === "forgotten")
    return (
      <div className="space-y-1 px-3 py-3 sm:px-4">
        <p className="text-sm font-medium">{gt("Forgotten memory")}</p>
        <p className="text-xs text-muted-foreground">
          {[time, deviceName(item.tombstone.deletingEnvironmentId), gt("Its text is gone")].join(
            " · ",
          )}
        </p>
      </div>
    );
  const shown = presentMemoryItem(item);
  const { title, rest } =
    item.status === "active"
      ? splitMemoryText(item.payload.text)
      : { title: statusLabel(shown.label), rest: "" };
  const meta =
    item.status === "active"
      ? [
          time,
          deviceName(item.revision.provenance.environmentId),
          sourceLabel(item),
          shown.syncLabel && statusLabel(shown.syncLabel),
          shown.provenanceLabel && statusLabel(shown.provenanceLabel),
        ]
      : [];
  const move = canMove ? memoryMoveCandidate(item) : null;
  return (
    <Collapsible open={open} onOpenChange={onOpenChange}>
      <CollapsibleTrigger
        render={
          <button
            type="button"
            className="flex w-full items-start justify-between gap-4 rounded-xl px-3 py-3 text-start outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-4"
          />
        }
      >
        <span className="min-w-0 flex-1 space-y-1">
          <span
            className={
              open
                ? "block text-sm font-medium wrap-anywhere"
                : "block truncate text-sm font-medium"
            }
          >
            {title}
          </span>
          {meta.length ? (
            <span className="block text-xs text-muted-foreground">
              {meta.filter(Boolean).join(" · ")}
            </span>
          ) : null}
        </span>
        <Badge variant="outline" size="lg">
          <span className="max-w-32 truncate">
            {item.scope.kind === "user" ? gt("Shared by all") : scopeTitle(item.scope)}
          </span>
        </Badge>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="space-y-3 px-3 pt-1 pb-4 text-sm sm:px-4">
          {rest ? <p className="whitespace-pre-wrap wrap-anywhere">{rest}</p> : null}
          {item.status === "active" ? (
            <MemoryChanges environmentId={environmentId} item={item} />
          ) : (
            <p>{gt("ntpo keeps this one aside until it is sorted out.")}</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {item.status === "active" && shown.canEdit ? (
              <Button
                size="sm"
                variant="outline"
                disabled={!canWrite}
                onClick={() => onEdit(item.memoryId)}
              >
                {gt("Edit memory")}
              </Button>
            ) : null}
            {move ? (
              <Button size="sm" variant="outline" onClick={() => onMove(move)}>
                {gt("Move memory")}
              </Button>
            ) : null}
            <MemoryForgetControl
              dialog
              environmentId={environmentId}
              item={item}
              onForgotten={onNotice}
            />
            <Button size="sm" variant="ghost" onClick={() => onOpenDetails(item.memoryId)}>
              {gt("Details")}
            </Button>
          </div>
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}

/** "Saved December 20 → edited today", once a memory has more than one version. */
function MemoryChanges({
  environmentId,
  item,
}: {
  environmentId: EnvironmentId;
  item: ActiveMemory;
}) {
  const gt = useGT();
  const locale = useLocale();
  const changed = item.revision.parents.length > 0;
  const history = useEnvironmentQuery(
    changed
      ? memoryEnvironment.history({
          environmentId,
          input: { memorySpaceId: item.memorySpaceId, memoryId: item.memoryId, limit: 40 },
        })
      : null,
  );
  const page = history.data ? Option.getOrNull(history.data) : null;
  if (!changed || !page || page.nextCursor) return null;
  const words = { today: gt("Today"), yesterday: gt("Yesterday") };
  const days = page.revisions
    .map(({ revision }) => revision.createdAtUtc)
    .toSorted()
    .map((at) => memoryDayLabel(at, locale, words));
  const first = days[0];
  const last = days.at(-1);
  if (!first || !last || days.length < 2) return null;
  return (
    <p className="text-xs text-muted-foreground">
      {days.length === 2
        ? gt("Saved {first} → edited {last}", { first, last })
        : gt("Saved {first} → edited {count} times, last {last}", {
            first,
            last,
            count: days.length - 1,
          })}
    </p>
  );
}
