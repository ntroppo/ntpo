import { useAtomValue } from "@effect/atom-react";
import type {
  EnvironmentId,
  MemoryId,
  MemoryScope,
  MemorySpaceId,
  ScopedThreadRef,
} from "@ntpo/contracts";
import type { MemoryMoveCandidate } from "@ntpo/client-runtime/memory-browsing";
import * as Option from "effect/Option";
import { useGT, useLocale } from "gt-react";
import { useRef, useState } from "react";
import { SearchIcon, XIcon } from "~/components/solar";
import { useDebouncedValue } from "../../state/queries";
import { memoryEnvironment } from "../../state/memory";
import { useEnvironmentQuery } from "../../state/query";
import { Button } from "../ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { MemoryDialogs, type MemoryDialog } from "./MemoryDialogs";
import { scopeId, useDeviceName, useOverviewRows, useScopeTitle } from "./MemoryOverview";
import { MemoryTimelineRow } from "./MemoryTimelineRow";
import { groupMemoryDays, memoryDayLabel, memoryRecordTime } from "./memoryTimeline.logic";
import { SettingsRow, SettingsSection } from "./settingsLayout";

const PAGE_SIZE = 40;
const SEARCH_DELAY_MS = 200;
const ANY = "any";

export type MemoryFilter = {
  readonly scope: MemoryScope | null;
  readonly environmentId: EnvironmentId | null;
};

type Place = { readonly environmentId: EnvironmentId; readonly memorySpaceId: MemorySpaceId };

/** Every project's memories by day, narrowed by project, device or words. */
export function MemoryTimeline({
  filter,
  origin,
  canWrite,
  canMove,
  adding,
  onAddingChange,
  onFilterChange,
  onClearOrigin,
  onOpenDetails,
  onNotice,
  ...place
}: Place & {
  filter: MemoryFilter;
  /** Only memories saved from this conversation. */
  origin: ScopedThreadRef | undefined;
  canWrite: boolean;
  canMove: boolean;
  adding: boolean;
  onAddingChange: (adding: boolean) => void;
  onFilterChange: (filter: MemoryFilter) => void;
  onClearOrigin: () => void;
  onOpenDetails: (memoryId: MemoryId) => void;
  onNotice: (message: string | null) => void;
}) {
  const gt = useGT();
  const deviceName = useDeviceName();
  const scopeTitle = useScopeTitle();
  const overview = useOverviewRows(place.environmentId, place.memorySpaceId);
  const rows = overview ?? [];
  const [text, setText] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const query = useDebouncedValue(text, SEARCH_DELAY_MS).trim();
  const [open, setOpen] = useState<MemoryId | null>(null);
  const [dialog, setDialog] = useState<MemoryDialog | null>(null);

  const scopes = new Map<string, MemoryScope>([["user-scope", { kind: "user" }]]);
  for (const { scope } of rows) if (scope.kind === "project") scopes.set(scopeId(scope), scope);
  if (filter.scope?.kind === "project") scopes.set(scopeId(filter.scope), filter.scope);
  const scopeValue = !filter.scope
    ? ANY
    : filter.scope.kind === "user"
      ? "user-scope"
      : scopeId(filter.scope);
  const devices = new Set(rows.map((row) => row.environmentId));
  if (filter.environmentId) devices.add(filter.environmentId);

  const input = {
    memorySpaceId: place.memorySpaceId,
    limit: PAGE_SIZE,
    ...(filter.scope ? { scope: filter.scope } : {}),
    ...(filter.environmentId ? { savedBy: filter.environmentId } : {}),
    ...(origin ? { origin } : {}),
    ...(query ? { query: query.slice(0, 200) } : {}),
  };
  const narrowed = Boolean(filter.scope || filter.environmentId || origin || query);
  const nothingSaved = overview !== null && rows.every((row) => row.count === 0) && !narrowed;
  return (
    <>
      {nothingSaved ? null : (
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-48 flex-1 max-sm:basis-full">
            <InputGroup>
              <InputGroupAddon align="inline-start">
                <SearchIcon aria-hidden className="size-3.5 text-muted-foreground" />
              </InputGroupAddon>
              <InputGroupInput
                ref={searchInputRef}
                type="search"
                aria-label={gt("Search memories")}
                placeholder={gt("Search memories")}
                value={text}
                maxLength={200}
                onChange={(event) => setText(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && text.length > 0) {
                    event.preventDefault();
                    event.stopPropagation();
                    setText("");
                  }
                }}
              />
              {text.length > 0 ? (
                <InputGroupAddon align="inline-end">
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={gt("Clear search")}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setText("");
                      searchInputRef.current?.focus();
                    }}
                  >
                    <XIcon aria-hidden className="size-3.5" />
                  </Button>
                </InputGroupAddon>
              ) : null}
            </InputGroup>
          </div>
          <div className="shrink-0">
            <Select
              value={scopeValue}
              onValueChange={(value) =>
                onFilterChange({ ...filter, scope: (value && scopes.get(value)) || null })
              }
            >
              <SelectTrigger className="w-auto min-w-0 max-w-64" aria-label={gt("Project")}>
                <SelectValue>
                  {filter.scope ? scopeTitle(filter.scope) : gt("All projects")}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup alignItemWithTrigger={false}>
                <SelectItem value={ANY}>{gt("All projects")}</SelectItem>
                {[...scopes].map(([id, scope]) => (
                  <SelectItem key={id} value={id}>
                    {scopeTitle(scope)}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
          <div className="shrink-0">
            <Select
              value={filter.environmentId ?? ANY}
              onValueChange={(value) =>
                onFilterChange({
                  ...filter,
                  environmentId: [...devices].find((id) => id === value) ?? null,
                })
              }
            >
              <SelectTrigger className="w-auto min-w-0 max-w-64" aria-label={gt("Device")}>
                <SelectValue>
                  {filter.environmentId ? deviceName(filter.environmentId) : gt("All devices")}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup alignItemWithTrigger={false}>
                <SelectItem value={ANY}>{gt("All devices")}</SelectItem>
                {[...devices].map((id) => (
                  <SelectItem key={id} value={id}>
                    {deviceName(id)}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
        </div>
      )}
      {origin ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          {gt("Only memories saved from this conversation")}
          <Button size="sm" variant="outline" onClick={onClearOrigin}>
            {gt("Show all memories")}
          </Button>
        </div>
      ) : null}
      <div className="flex flex-col gap-6">
        <MemoryTimelinePages
          key={JSON.stringify(input)}
          environmentId={place.environmentId}
          input={input}
          narrowed={narrowed}
          open={open}
          canWrite={canWrite}
          canMove={canMove}
          onOpenChange={setOpen}
          onEdit={(memoryId) => setDialog({ kind: "edit", memoryId })}
          onMove={(candidate) => setDialog({ kind: "move", candidate })}
          onOpenDetails={onOpenDetails}
          onNotice={onNotice}
        />
      </div>
      <MemoryDialogs
        {...place}
        dialog={adding ? { kind: "add" } : dialog}
        addScope={filter.scope ?? { kind: "user" }}
        onClose={() => {
          setDialog(null);
          onAddingChange(false);
        }}
      />
    </>
  );
}

type TimelineInput = Parameters<typeof memoryEnvironment.timeline>[0]["input"];
type RowActions = {
  readonly open: MemoryId | null;
  readonly canWrite: boolean;
  readonly canMove: boolean;
  readonly onOpenChange: (memoryId: MemoryId | null) => void;
  readonly onEdit: (memoryId: MemoryId) => void;
  readonly onMove: (candidate: MemoryMoveCandidate) => void;
  readonly onOpenDetails: (memoryId: MemoryId) => void;
  readonly onNotice: (message: string | null) => void;
};

/** `after` is the time of the row just above, whose day heading the page continues. */
type PageStart = { readonly cursor: string | null; readonly after: string | null };

function MemoryTimelinePages({
  input,
  ...props
}: RowActions & {
  environmentId: EnvironmentId;
  input: TimelineInput;
  narrowed: boolean;
}) {
  const [pages, setPages] = useState<ReadonlyArray<PageStart>>([{ cursor: null, after: null }]);
  return pages.map(({ cursor, after }, index) => (
    <MemoryTimelinePage
      key={cursor ?? "first"}
      {...props}
      input={cursor ? { ...input, cursor } : input}
      first={index === 0}
      after={after}
      last={index === pages.length - 1}
      onMore={(next) => setPages([...pages, next])}
    />
  ));
}

function MemoryTimelinePage({
  environmentId,
  input,
  narrowed,
  first,
  after,
  last,
  onMore,
  ...actions
}: RowActions & {
  environmentId: EnvironmentId;
  input: TimelineInput;
  narrowed: boolean;
  first: boolean;
  after: string | null;
  last: boolean;
  onMore: (next: PageStart) => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const target = { environmentId, input };
  const query = useEnvironmentQuery(memoryEnvironment.timeline(target));
  const reply = useAtomValue(memoryEnvironment.timeline.reply(target));
  const page = query.data ? Option.getOrNull(query.data) : null;
  if (!page)
    return (
      <SettingsSection title={gt("Records")} hideTitle>
        {query.error ? (
          <SettingsRow
            title={gt("Could not load memories")}
            description={<span role="alert">{query.error}</span>}
            control={
              <Button size="sm" variant="outline" onClick={query.refresh}>
                {gt("Retry")}
              </Button>
            }
          />
        ) : reply === null ? (
          <SettingsRow title={gt("Loading memories")} />
        ) : (
          <SettingsRow
            title={gt("Memory text hidden after a minute.")}
            control={
              <Button size="sm" variant="outline" onClick={query.refresh}>
                {gt("Show again")}
              </Button>
            }
          />
        )}
      </SettingsSection>
    );
  if (first && page.items.length === 0 && !page.nextCursor)
    return (
      <SettingsSection title={gt("Records")} hideTitle>
        <SettingsRow
          title={narrowed ? gt("No memories found") : gt("No memories yet.")}
          description={
            narrowed
              ? gt("Try other words, or choose all projects and devices.")
              : gt("Memories your agents or you save appear here by day.")
          }
        />
      </SettingsSection>
    );
  const words = { today: gt("Today"), yesterday: gt("Yesterday") };
  const dayLabel = (at: string) => memoryDayLabel(at, locale, words);
  const { nextCursor } = page;
  const lastItem = page.items.at(-1);
  return (
    <>
      {groupMemoryDays(page.items).map((group, index) => (
        <SettingsSection
          key={group.at ?? "held"}
          title={group.at === null ? gt("Needs a look") : dayLabel(group.at)}
          hideTitle={
            index === 0 &&
            after !== null &&
            group.at !== null &&
            dayLabel(after) === dayLabel(group.at)
          }
        >
          {group.items.map((item) => (
            <MemoryTimelineRow
              key={item.memoryId}
              environmentId={environmentId}
              item={item}
              open={actions.open === item.memoryId}
              onOpenChange={(open) => actions.onOpenChange(open ? item.memoryId : null)}
              canWrite={actions.canWrite}
              canMove={actions.canMove}
              onEdit={actions.onEdit}
              onMove={actions.onMove}
              onOpenDetails={actions.onOpenDetails}
              onNotice={actions.onNotice}
            />
          ))}
        </SettingsSection>
      ))}
      {last && nextCursor ? (
        <div className="flex justify-center">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              onMore({
                cursor: nextCursor,
                after: lastItem ? memoryRecordTime(lastItem) : after,
              })
            }
          >
            {gt("Show older memories")}
          </Button>
        </div>
      ) : null}
    </>
  );
}
