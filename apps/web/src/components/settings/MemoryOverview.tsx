import {
  repositoryGroupingKeyOf,
  type EnvironmentId,
  type MemoryItem,
  type MemoryOverview,
  type MemoryScope,
  type MemorySpaceId,
} from "@ntpo/contracts";
import * as Option from "effect/Option";
import { useGT, useLocale } from "gt-react";
import { useProjects } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { memoryEnvironment } from "../../state/memory";
import { useEnvironmentQuery } from "../../state/query";
import { formatLocalizedRelativeTimeLabel } from "../../timestampFormat";
import { Button } from "../ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { SettingsSection } from "./settingsLayout";

type Row = MemoryOverview["rows"][number];

/** One number in the table: the memories one device saved for one project. */
export type MemoryOverviewCell = {
  readonly scope: MemoryScope;
  readonly environmentId: EnvironmentId;
  readonly title: string;
};

const WEEK_MS = 7 * 24 * 3_600_000;

export function savedLabel(iso: string, locale: string) {
  if (Date.now() - Date.parse(iso) < WEEK_MS) return formatLocalizedRelativeTimeLabel(iso, locale);
  return new Date(iso).toLocaleDateString(locale, { month: "long", day: "numeric" });
}

export const scopeId = (scope: MemoryScope) => JSON.stringify(scope);

export function useDeviceName() {
  const gt = useGT();
  const { environments } = useEnvironments();
  return (id: EnvironmentId) =>
    environments.find((item) => item.environmentId === id)?.label ??
    gt("Unknown device {id}", { id: id.slice(0, 4) });
}

export function useOverviewRows(environmentId: EnvironmentId, memorySpaceId: MemorySpaceId) {
  const query = useEnvironmentQuery(
    memoryEnvironment.overview({ environmentId, input: { memorySpaceId } }),
  );
  return query.data ? (Option.getOrNull(query.data)?.rows ?? null) : null;
}

/** Any device's copy of a project names it, since memories follow the repository between them. */
export function useScopeTitle() {
  const gt = useGT();
  const projects = useProjects();
  return (scope: MemoryScope): string => {
    if (scope.kind === "thread") return gt("One conversation");
    if (scope.kind === "user") return gt("Shared by all projects");
    const key = scope.projectKey;
    if (key.kind === "explicit") return key.sharedProjectId;
    const project = projects.find(
      (item) =>
        item.repositoryIdentity &&
        repositoryGroupingKeyOf(item.repositoryIdentity) === key.groupingKey,
    );
    return project?.title ?? key.groupingKey.split("/").at(-1) ?? key.groupingKey;
  };
}

export function MemoryOverviewSection({
  environmentId,
  memorySpaceId,
  selected,
  onSelect,
}: {
  environmentId: EnvironmentId;
  memorySpaceId: MemorySpaceId;
  selected: MemoryOverviewCell | null;
  onSelect: (cell: MemoryOverviewCell) => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const deviceName = useDeviceName();
  const scopeTitle = useScopeTitle();
  const rows = useOverviewRows(environmentId, memorySpaceId);
  if (!rows) return null;

  const others = [...new Set(rows.map((row) => row.environmentId))]
    .filter((id) => id !== environmentId)
    .toSorted((left, right) => deviceName(left).localeCompare(deviceName(right)));
  const devices = [environmentId, ...others];
  const shared: MemoryScope = { kind: "user" };
  const byScope = new Map<string, { scope: MemoryScope; saved: Row[] }>([
    [scopeId(shared), { scope: shared, saved: [] }],
  ]);
  for (const row of rows) {
    const id = scopeId(row.scope);
    const group = byScope.get(id);
    if (group) group.saved.push(row);
    else byScope.set(id, { scope: row.scope, saved: [row] });
  }

  return (
    <SettingsSection
      title={gt("Where memories are saved")}
      headerAction={
        rows.length > 0 ? (
          <span className="text-meta text-muted-foreground">
            {gt("Select a number to see only those memories.")}
          </span>
        ) : undefined
      }
    >
      <div className="px-1 sm:px-2">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">{gt("Project")}</TableHead>
              {devices.map((id) => (
                <TableHead key={id} scope="col">
                  <div className="px-2 text-right">{deviceName(id)}</div>
                </TableHead>
              ))}
              <TableHead scope="col">
                <div className="text-right">{gt("Last saved")}</div>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...byScope].map(([id, { scope, saved }]) => {
              const title = scopeTitle(scope);
              const last = saved
                .map((row) => row.lastSavedAtUtc)
                .toSorted()
                .at(-1);
              return (
                <TableRow key={id}>
                  <TableHead scope="row">
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <div className="w-fit max-w-28 truncate text-sm sm:max-w-56">{title}</div>
                        }
                      />
                      <TooltipPopup>{title}</TooltipPopup>
                    </Tooltip>
                  </TableHead>
                  {devices.map((device) => {
                    const count = saved.find((row) => row.environmentId === device)?.count ?? 0;
                    const pressed =
                      selected?.environmentId === device && scopeId(selected.scope) === id;
                    return (
                      <TableCell key={device}>
                        <div className="flex justify-end">
                          {count > 0 ? (
                            <Button
                              size="xs"
                              variant={pressed ? "secondary" : "ghost"}
                              aria-pressed={pressed}
                              aria-label={gt("{title}, {count} memories saved on {device}", {
                                title,
                                count,
                                device: deviceName(device),
                              })}
                              onClick={() => onSelect({ scope, environmentId: device, title })}
                            >
                              <span className="text-sm tabular-nums">{count}</span>
                            </Button>
                          ) : (
                            <span className="px-2 text-sm text-muted-foreground">–</span>
                          )}
                        </div>
                      </TableCell>
                    );
                  })}
                  <TableCell>
                    <div className="text-right text-muted-foreground">
                      {last ? savedLabel(last, locale) : "–"}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </SettingsSection>
  );
}

/** Names the number the list below is narrowed to, and widens it again. */
export function MemoryOverviewFilter({
  environmentId,
  memorySpaceId,
  cell,
  onClear,
}: {
  environmentId: EnvironmentId;
  memorySpaceId: MemorySpaceId;
  cell: MemoryOverviewCell;
  onClear: () => void;
}) {
  const gt = useGT();
  const deviceName = useDeviceName();
  const rows = useOverviewRows(environmentId, memorySpaceId);
  const row = rows?.find(
    (item) =>
      item.environmentId === cell.environmentId && scopeId(item.scope) === scopeId(cell.scope),
  );
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <span className="text-meta text-muted-foreground">
        {gt("{title} · {device} · {count} memories", {
          title: cell.title,
          device: deviceName(cell.environmentId),
          count: row?.count ?? 0,
        })}
      </span>
      <Button size="xs" variant="outline" onClick={onClear}>
        {gt("Show all devices")}
      </Button>
    </div>
  );
}

export function MemorySavedLine({ item }: { item: MemoryItem }) {
  const gt = useGT();
  const locale = useLocale();
  const deviceName = useDeviceName();
  if (item.status !== "active") return null;
  const { provenance, createdAtUtc } = item.revision;
  return (
    <>
      {gt("Saved on {device}", { device: deviceName(provenance.environmentId) })} ·{" "}
      {savedLabel(createdAtUtc, locale)}{" "}
    </>
  );
}
