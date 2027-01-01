import { useAtomValue } from "@effect/atom-react";
import type {
  EnvironmentId,
  MemoryHubSettingsView,
  MemorySpaceId,
  MemorySyncStatus,
} from "@ntpo/contracts";
import { presentMemorySync } from "@ntpo/client-runtime/memory-presentation";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useLocale, useMessages } from "gt-react";
import { useEffect, useState, type ReactNode } from "react";
import { useEnvironmentSettings } from "../../hooks/useSettings";
import { useEnvironment } from "../../state/environments";
import { memoryEnvironment } from "../../state/memory";
import { useAtomCommand } from "../../state/use-atom-command";
import { ChevronLeftIcon, ChevronRightIcon } from "../solar";
import { Button } from "../ui/button";
import { MemoryAgentAccessSettings } from "./MemoryAgentAccessSettings";
import { memoryProblems, WebMemorySuggestions } from "./MemoryErgonomics";
import { MemoryGenerationSettings } from "./MemoryGenerationSettings";
import {
  MemoryOverviewSection,
  savedLabel,
  useDeviceName,
  useOverviewRows,
} from "./MemoryOverview";
import { validateMemorySettingsSearch, type MemorySettingsSearch } from "./MemorySettings.logic";
import { MemoryAdministration } from "./MemorySharingSettings";
import { MemoryTimeline, type MemoryFilter } from "./MemoryTimeline";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useMemoryStatusLabel } from "./useMemoryStatusLabel";

type View = NonNullable<MemorySettingsSearch["view"]>;

/**
 * Memory settings as a short first page with the records, the counts and sharing behind it.
 * Servers without `memory.timeline` keep the single page in MemorySettings.
 */
export function MemoryPages({
  target,
  environmentId,
  memorySpaceId,
  sync,
  syncError,
  onRefreshSync,
  canRead,
  canAdmin,
  renderDetails,
}: {
  target: MemorySettingsSearch;
  environmentId: EnvironmentId;
  memorySpaceId: MemorySpaceId | null;
  sync: MemorySyncStatus | null;
  syncError: string | null;
  onRefreshSync: () => void;
  canRead: boolean;
  canAdmin: boolean;
  /** One memory's full history, for links that name it. */
  renderDetails: ((onNotice: (message: string) => void) => ReactNode) | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<MemoryFilter>({ scope: null, environmentId: null });
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const memory = useEnvironment(environmentId)?.serverConfig?.environment.capabilities.memory;
  const writable = useAtomValue(memoryEnvironment.upsert.permissionAtom(environmentId));
  const canMove =
    useAtomValue(memoryEnvironment.move.permissionAtom(environmentId)) &&
    memory?.scopeMoves === true;
  const enabled = sync !== null && sync.state !== "disabled" && sync.state !== "bootstrapping";
  const view = target.view ?? (target.memoryId || target.originThreadId ? "records" : null);

  function open(next: View | null, extra: Record<string, unknown> = {}) {
    setNotice(null);
    void navigate({
      to: "/settings/memory",
      // Keep an implicit space implicit: adding its resolved ID remounts the page.
      search: validateMemorySettingsSearch({
        environmentId,
        memorySpaceId: target.memorySpaceId,
        ...(next ? { view: next } : {}),
        ...extra,
      }),
      hash: "",
    });
  }

  if (view === null)
    return (
      <>
        <SettingsSection title={gt("Memory status")} hideTitle>
          <MemoryHealth
            environmentId={environmentId}
            memorySpaceId={canRead ? memorySpaceId : null}
            sync={sync}
            error={syncError === null ? null : m(syncError)}
            onRetry={onRefreshSync}
          />
        </SettingsSection>
        {memorySpaceId && canRead && memory?.saveSuggestions ? (
          <WebMemorySuggestions
            environmentId={environmentId}
            memorySpaceId={memorySpaceId}
            onSaved={onRefreshSync}
          />
        ) : null}
        <MemoryGenerationSettings environmentId={environmentId} hideTitle />
        <MemoryAgentAccessSettings environmentId={environmentId} />
        <SettingsSection title={gt("Saved memories")} hideTitle>
          {memorySpaceId && canRead ? (
            <>
              <MemoryLink
                title={gt("Records")}
                description={gt("When, for which project and what was saved")}
                onOpen={() => open("records")}
              />
              <MemoryCountsLink
                environmentId={environmentId}
                memorySpaceId={memorySpaceId}
                onOpen={() => open("overview")}
              />
            </>
          ) : (
            <SettingsRow
              title={
                !canRead
                  ? gt("Memory read permission required")
                  : sync?.state === "disabled"
                    ? gt("Turn on memory to see and save memories.")
                    : gt("Memory is getting ready.")
              }
            />
          )}
          <MemorySharingLink
            environmentId={environmentId}
            canAdmin={canAdmin}
            onOpen={() => open("sharing")}
          />
        </SettingsSection>
      </>
    );

  const showsDetails =
    view === "records" && target.memoryId !== undefined && renderDetails !== null;
  const title =
    view === "records"
      ? gt("Records")
      : view === "overview"
        ? gt("By project and device")
        : gt("Devices and sharing");
  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button
            size="icon-sm"
            variant="ghost"
            className="-ms-2"
            aria-label={gt("Back")}
            onClick={() => open(showsDetails ? "records" : null)}
          >
            <ChevronLeftIcon aria-hidden />
          </Button>
          <h2 className="text-section font-semibold">{showsDetails ? gt("Details") : title}</h2>
        </div>
        {view === "records" && !showsDetails && memorySpaceId && canRead ? (
          <Button size="sm" disabled={!writable || !enabled} onClick={() => setAdding(true)}>
            {gt("Add a memory")}
          </Button>
        ) : null}
      </div>
      {notice ? (
        <p role="status" className="text-sm">
          {notice}
        </p>
      ) : null}
      {view === "sharing" ? (
        canAdmin ? (
          <div className="flex flex-col gap-8">
            <MemoryAdministration
              environmentId={environmentId}
              onSharingRefresh={onRefreshSync}
              sync={sync}
            />
          </div>
        ) : (
          <SettingsSection title={gt("Sharing")}>
            <SettingsRow
              title={gt("Sharing unavailable")}
              description={gt("Settings write permission is required to manage sharing.")}
            />
          </SettingsSection>
        )
      ) : !memorySpaceId || !canRead ? (
        <SettingsSection title={title} hideTitle>
          <SettingsRow
            title={canRead ? gt("Memory is getting ready.") : gt("Memory read permission required")}
          />
        </SettingsSection>
      ) : view === "overview" ? (
        <MemoryOverviewSection
          environmentId={environmentId}
          memorySpaceId={memorySpaceId}
          selected={null}
          onSelect={(cell) => {
            setFilter({ scope: cell.scope, environmentId: cell.environmentId });
            open("records");
          }}
        />
      ) : showsDetails ? (
        <div className="flex flex-col gap-8">{renderDetails((message) => setNotice(message))}</div>
      ) : (
        <MemoryTimeline
          environmentId={environmentId}
          memorySpaceId={memorySpaceId}
          filter={filter}
          origin={
            target.originThreadId ? { environmentId, threadId: target.originThreadId } : undefined
          }
          canWrite={writable && enabled}
          canMove={canMove && enabled}
          adding={adding}
          onAddingChange={setAdding}
          onFilterChange={setFilter}
          onClearOrigin={() => open("records")}
          onOpenDetails={(memoryId) => open("records", { memorySpaceId, memoryId })}
          onNotice={setNotice}
        />
      )}
    </div>
  );
}

function MemoryHealth({
  environmentId,
  memorySpaceId,
  sync,
  error,
  onRetry,
}: {
  environmentId: EnvironmentId;
  memorySpaceId: MemorySpaceId | null;
  sync: MemorySyncStatus | null;
  error: string | null;
  onRetry: () => void;
}) {
  const gt = useGT();
  const statusLabel = useMemoryStatusLabel();
  const paused = useEnvironmentSettings(
    environmentId,
    (settings) => settings.conversationMemoryEnabled === false,
  );
  if (error)
    return (
      <SettingsRow
        title={gt("Could not load memory status")}
        control={
          <Button size="sm" variant="outline" onClick={onRetry}>
            {gt("Retry")}
          </Button>
        }
      />
    );
  if (!sync) return <SettingsRow title={gt("Checking memory…")} />;
  const problems = memoryProblems(sync);
  const [dot, title] = problems.length
    ? ["bg-warning", gt("Memory needs attention")]
    : sync.state !== "online"
      ? [
          sync.state === "error" || sync.state === "offline" ? "bg-warning" : "bg-muted-foreground",
          statusLabel(presentMemorySync(sync).label),
        ]
      : paused
        ? ["bg-muted-foreground", gt("Paused in conversations")]
        : ["bg-success", gt("Working normally")];
  return (
    <SettingsRow
      title={
        <span className="flex items-center gap-2">
          <span aria-hidden className={`size-2 shrink-0 rounded-full ${dot}`} />
          {title}
        </span>
      }
      description={
        <>
          {problems.length ? <>{problems.map(statusLabel).join(". ")} · </> : null}
          {memorySpaceId ? (
            <MemoryLastSaved environmentId={environmentId} memorySpaceId={memorySpaceId} />
          ) : (
            gt("Turn on memory to see and save memories.")
          )}
        </>
      }
    />
  );
}

type Place = { readonly environmentId: EnvironmentId; readonly memorySpaceId: MemorySpaceId };

function MemoryLastSaved({ environmentId, memorySpaceId }: Place) {
  const gt = useGT();
  const locale = useLocale();
  const rows = useOverviewRows(environmentId, memorySpaceId);
  if (!rows) return null;
  const last = rows
    .map((row) => row.lastSavedAtUtc)
    .toSorted()
    .at(-1);
  if (!last) return gt("No memories yet.");
  return gt("Last saved {time} · {count} memories", {
    time: savedLabel(last, locale),
    count: rows.reduce((total, row) => total + row.count, 0),
  });
}

function MemoryCountsLink({ onOpen, ...place }: Place & { onOpen: () => void }) {
  const gt = useGT();
  const rows = useOverviewRows(place.environmentId, place.memorySpaceId);
  const projects = new Set(
    rows?.flatMap(({ scope }) => (scope.kind === "project" ? [JSON.stringify(scope)] : [])),
  );
  const devices = new Set(rows?.map((row) => row.environmentId));
  return (
    <MemoryLink
      title={gt("By project and device")}
      description={
        rows?.length
          ? gt("Projects: {projects} · devices: {devices}", {
              projects: projects.size,
              devices: devices.size,
            })
          : gt("How many memories each project and device has")
      }
      onOpen={onOpen}
    />
  );
}

function MemorySharingLink({
  environmentId,
  canAdmin,
  onOpen,
}: {
  environmentId: EnvironmentId;
  canAdmin: boolean;
  onOpen: () => void;
}) {
  const gt = useGT();
  const deviceName = useDeviceName();
  const load = useAtomCommand(memoryEnvironment.hubSettingsGet, { reportFailure: false });
  const [hub, setHub] = useState<MemoryHubSettingsView | null>(null);
  // oxlint-disable-next-line ntpo/react-effect-budget -- the hub settings are a one-time command, not a cached query
  useEffect(() => {
    if (!canAdmin) return;
    let current = true;
    void load({ environmentId, input: {} }).then((result) => {
      if (current && result._tag === "Success") setHub(result.value);
    });
    return () => {
      current = false;
    };
  }, [canAdmin, environmentId, load]);
  const settings = hub?.settings;
  return (
    <MemoryLink
      title={gt("Devices and sharing")}
      description={
        settings?.mode === "hub"
          ? gt("This device is the hub.")
          : settings?.mode === "member"
            ? gt("Connected to {device}.", { device: deviceName(settings.hubEnvironmentId) })
            : settings?.mode === "disabled"
              ? gt("Memory sharing off")
              : gt("Choose which devices share memories")
      }
      onOpen={onOpen}
    />
  );
}

function MemoryLink({
  title,
  description,
  onOpen,
}: {
  title: string;
  description: string;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center justify-between gap-4 rounded-xl px-3 py-3 text-start outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-4"
    >
      <span className="min-w-0 space-y-1">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{description}</span>
      </span>
      <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}
