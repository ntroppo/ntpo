import { msg } from "gt-react";
import {
  STORAGE_CLEAN_MAX_ITEMS,
  type HostDiskPressure,
  type HostDiskUsage,
  type StorageCleanItem,
  type StorageCleanResult,
  type StorageItem,
  type StorageItemKind,
} from "@ntpo/contracts";

import { formatBytes } from "~/lib/formatBytes";

export const STORAGE_KIND_LABELS: Readonly<Record<StorageItemKind, string>> = {
  worktree: msg("Worktrees"),
  build_output: msg("Build outputs in worktrees"),
  orphan_folder: msg("Leftover folders"),
  stale_registration: msg("Missing worktrees git still lists"),
  runtime_version: msg("ntpo runtimes"),
  rotated_logs: msg("Rotated logs"),
  temp: msg("Temporary folders"),
  attachments: msg("Files of deleted threads"),
  kache: msg("kache build cache"),
};

export interface StorageKindTotal {
  readonly kind: StorageItemKind;
  readonly label: string;
  readonly count: number;

  readonly bytes: number;
  readonly removableBytes: number;
}

export const confirmationFiles = (item: StorageItem) =>
  item.files?.map((file) => ({ path: file.path, size: formatBytes(file.bytes) })) ?? [];

export function storageTotals(items: ReadonlyArray<StorageItem>): ReadonlyArray<StorageKindTotal> {
  return (Object.keys(STORAGE_KIND_LABELS) as ReadonlyArray<StorageItemKind>).flatMap((kind) => {
    const ofKind = items.filter((item) => item.kind === kind);
    if (ofKind.length === 0) return [];
    return [
      {
        kind,
        label: STORAGE_KIND_LABELS[kind],
        count: ofKind.length,
        bytes: ofKind.reduce((sum, item) => sum + (item.bytes ?? 0), 0),
        removableBytes: ofKind
          .filter((item) => item.state === "removable")
          .reduce((sum, item) => sum + (item.bytes ?? 0), 0),
      },
    ];
  });
}

export const initialSelection = (items: ReadonlyArray<StorageItem>): ReadonlySet<string> =>
  new Set(
    items.filter((item) => item.state === "removable" && item.selected).map((item) => item.id),
  );

export function selectionSummary(items: ReadonlyArray<StorageItem>, selected: ReadonlySet<string>) {
  const chosen = items.filter((item) => item.state === "removable" && selected.has(item.id));
  return {
    items: chosen,
    count: chosen.length,
    bytes: chosen.reduce((sum, item) => sum + (item.bytes ?? 0), 0),
    unmeasured: chosen.filter((item) => item.bytes === null).length,
  };
}

export function cleanupBatches(
  items: ReadonlyArray<Pick<StorageItem, "id" | "token">>,
): ReadonlyArray<ReadonlyArray<StorageCleanItem>> {
  const batches: Array<ReadonlyArray<StorageCleanItem>> = [];
  for (let start = 0; start < items.length; start += STORAGE_CLEAN_MAX_ITEMS)
    batches.push(
      items.slice(start, start + STORAGE_CLEAN_MAX_ITEMS).map(({ id, token }) => ({ id, token })),
    );
  return batches;
}

export function mergeCleanResults(
  results: ReadonlyArray<StorageCleanResult>,
): StorageCleanResult | null {
  const last = results.at(-1);
  if (last === undefined) return null;
  return {
    results: results.flatMap((result) => result.results),
    freedBytes: results.reduce((sum, result) => sum + result.freedBytes, 0),
    logPath: last.logPath,
  };
}

export const largestWorktrees = (items: ReadonlyArray<StorageItem>, limit: number) =>
  items
    .filter((item) => item.kind === "worktree")
    .toSorted((left, right) => (right.bytes ?? -1) - (left.bytes ?? -1))
    .slice(0, limit);

export function diskSummary(disk: HostDiskUsage | null, pressure: HostDiskPressure | null) {
  const reading = pressure ?? disk;
  if (reading === null || reading.totalBytes <= 0) return null;
  return {
    free: formatBytes(reading.availableBytes),
    total: formatBytes(reading.totalBytes),
    percent: Math.round((reading.availableBytes / reading.totalBytes) * 100),
    level: pressure?.level ?? null,
  };
}

export const STORAGE_STATE_LABELS = {
  removable: msg("Can be removed"),
  needs_attention: msg("Needs attention"),
  protected: msg("In use"),
  report_only: msg("Shown only"),
} as const satisfies Record<StorageItem["state"], string>;

export { formatLocalizedRelativeTimeLabel as storageRelativeTime } from "../../timestampFormat";

const UNCHECKED_SERVER_NOTE =
  /^Not every NTPO server on this machine could be checked \(([\s\S]*)\), so no checkout is offered for removal\.$/u;

export interface StorageNote {
  readonly text: string;
  /** The server's own reasons, one per line, when the text stands for several. */
  readonly detail?: string;
}

/** The server writes one note per unreadable server; they all mean the same thing here. */
export function storageNotes(notes: ReadonlyArray<string>, ko: boolean): StorageNote[] {
  const reasons = notes.flatMap((note) => UNCHECKED_SERVER_NOTE.exec(note)?.[1] ?? []);
  const others = notes
    .filter((note) => !UNCHECKED_SERVER_NOTE.test(note))
    .map((text) => ({ text }));
  if (reasons.length === 0) return others;
  const count = reasons.length;
  return [
    {
      text: ko
        ? `확인하지 못한 ntpo 서버가 ${count}개 있어서, 지울 수 있는 작업 트리를 표시하지 않았어요.`
        : `${count} ntpo ${count === 1 ? "server" : "servers"} could not be checked, so no checkout is offered for removal.`,
      detail: reasons.join("\n"),
    },
    ...others,
  ];
}
