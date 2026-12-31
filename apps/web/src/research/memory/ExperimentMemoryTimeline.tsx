import type { EnvironmentId } from "@ntpo/contracts";
import { useState } from "react";

import { useInsertIntoComposer } from "~/components/chat/useInsertIntoComposer";
import { PlusIcon } from "~/components/solar";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { CollapsibleRegion } from "~/components/ui/collapsible";
import { Input } from "~/components/ui/input";
import { Switch } from "~/components/ui/switch";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { cn } from "~/lib/utils";
import { useResearchLocale } from "../i18n";
import { DecisionFlowView } from "./DecisionFlowView";
import { ExperimentLogMigrationBanner } from "./ExperimentLogMigrationBanner";
import {
  AddMemoryForm,
  EditMemoryForm,
  type MemoryEdit,
  memoryEditInput,
  startMemoryEdit,
} from "./ExperimentMemoryForm";
import {
  type ExperimentMemoryEntry,
  type ExperimentVerdict,
  formatExperimentMemoryPromptBlock,
} from "./experimentMemoryModel";
import { ExperimentMemoryRow } from "./ExperimentMemoryRow";
import { ExperimentMemorySync, type SyncExperimentMemory } from "./ExperimentMemorySync";
import { useUnmigratedExperimentMemories } from "./unmigratedExperimentMemories";
import { type ExperimentLogState, useExperimentLog } from "./useExperimentLog";

const FILTERS: ReadonlyArray<{
  readonly value: ExperimentVerdict | "all";
  readonly ko: string;
  readonly en: string;
}> = [
  { value: "all", ko: "전체", en: "All" },
  { value: "success", ko: "성공", en: "Success" },
  { value: "failure", ko: "실패 기록", en: "Failures" },
  { value: "hold", ko: "보류", en: "On hold" },
];

const VIEWS = [
  { value: "list", ko: "목록", en: "List" },
  { value: "timeline", ko: "시간순", en: "Timeline" },
] as const;

function matches(entry: ExperimentMemoryEntry, query: string): boolean {
  const { title, hypothesis, change, result, lesson, serverLabel } = entry;
  return [title, hypothesis, change, result, lesson, serverLabel].some((text) =>
    text?.toLowerCase().includes(query),
  );
}

/** Never says "synced" while the entries on screen may be out of date. */
function storageLabel({ mode, loaded, readFailed }: ExperimentLogState, ko: boolean): string {
  if (mode === "local") return ko ? "이 기기 저장" : "Stored on this device";
  if (readFailed) return ko ? "동기화 안 됨" : "Not synced";
  if (!loaded) return ko ? "불러오는 중" : "Loading";
  return ko ? "서버 동기화됨" : "Synced to server";
}

function LogError({ log, ko }: { readonly log: ExperimentLogState; readonly ko: boolean }) {
  const [retrying, setRetrying] = useState(false);
  if (log.error === null) return null;
  const summary =
    log.mode === "local"
      ? null
      : log.errorSource === "read"
        ? ko
          ? "실험 기록을 불러오지 못했어요."
          : "Could not load the experiment log."
        : ko
          ? "마지막 변경을 저장하지 못했어요."
          : "The last change was not saved.";
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-2 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive-foreground"
    >
      <p className="min-w-48 flex-1 wrap-anywhere">
        {summary} {log.error}
      </p>
      <Button
        type="button"
        variant="outline"
        size="xs"
        disabled={retrying}
        onClick={() => {
          setRetrying(true);
          void log.reload().finally(() => setRetrying(false));
        }}
      >
        {log.mode === "server" && log.errorSource === "write"
          ? ko
            ? "최신 기록 불러오기"
            : "Reload the log"
          : ko
            ? "다시 시도"
            : "Try again"}
      </Button>
    </div>
  );
}

export function ExperimentMemoryTimeline({
  environmentId,
  projectKey,
  onUseInChat,
  onSyncRepo,
  inReport = false,
}: {
  /** Without it the log comes from the surrounding research views' server, or else this browser. */
  readonly environmentId?: EnvironmentId | undefined;
  readonly projectKey: string;
  /** Receives the prompt instead of the visible composer. */
  readonly onUseInChat?: ((prompt: string) => void) | undefined;
  /** Without it there is no project folder to write to, and the button is left out. */
  readonly onSyncRepo?: SyncExperimentMemory | undefined;
  /** Adds the report's section divider and stays hidden until the project has a memory. */
  readonly inReport?: boolean;
}) {
  const ko = useResearchLocale() === "ko";
  const insertIntoComposer = useInsertIntoComposer();
  const log = useExperimentLog({ environmentId, projectId: projectKey });
  const { entries } = log;
  const unmigrated = useUnmigratedExperimentMemories(projectKey, log.mode);
  const [edit, setEdit] = useState<MemoryEdit | null>(null);
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState<ExperimentVerdict | "all">("all");
  const [view, setView] = useState<(typeof VIEWS)[number]["value"]>("list");
  const [search, setSearch] = useState("");
  // Deleting the last memory must not take the section away under the pointer.
  const [shown, setShown] = useState(!inReport);
  const hasSomething = entries.length > 0 || unmigrated.length > 0 || log.error !== null;
  if (!shown && hasSomething) setShown(true);
  if (!shown && !hasSomething) return null;

  const query = search.trim().toLowerCase();
  const visible =
    filter === "all" && !query
      ? entries
      : entries.filter(
          (entry) =>
            (filter === "all" || entry.verdict === filter) && (!query || matches(entry, query)),
        );
  const insert = onUseInChat ?? insertIntoComposer;
  const heading = ko ? "실험 기록" : "Experiment log";

  const saveEdit = async (current: MemoryEdit) => {
    setEdit({ ...current, saving: true, error: null });
    const result = await log.putEntry(memoryEditInput(current));
    // Another edit may have replaced this one, and typing may have gone on meanwhile.
    setEdit((latest) => {
      if (latest?.base !== current.base) return latest;
      if (result.ok) return null;
      return result.conflict
        ? { ...latest, saving: false, conflict: result.latest }
        : { ...latest, saving: false, error: result.error };
    });
  };
  const editForm = edit ? (
    <EditMemoryForm
      edit={edit}
      ko={ko}
      onChange={setEdit}
      onSave={() => void saveEdit(edit)}
      onCancel={() => setEdit(null)}
    />
  ) : null;
  const editedRowShown = view === "list" && visible.some((entry) => entry.id === edit?.base.id);

  return (
    <section
      aria-label={heading}
      className={cn("min-w-0 space-y-3", inReport && "border-t border-border/60 pt-4")}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-section font-semibold">{heading}</h4>
        <Badge variant="secondary">{storageLabel(log, ko)}</Badge>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="me-auto inline-flex items-center gap-2 text-sm">
          {ko ? "자동 참고" : "Use automatically"}
          <Switch
            size="sm"
            checked={log.autoInject}
            disabled={!log.loaded}
            onCheckedChange={(enabled) => void log.setAutoInject(enabled)}
          />
        </label>
        <Button
          type="button"
          variant="outline"
          size="compact"
          aria-expanded={adding}
          onClick={() => setAdding((open) => !open)}
        >
          <PlusIcon aria-hidden />
          {ko ? "기록 추가" : "Add record"}
        </Button>
        {onSyncRepo ? (
          <ExperimentMemorySync
            entries={entries}
            loaded={log.loaded}
            onSyncRepo={onSyncRepo}
            ko={ko}
          />
        ) : null}
      </div>
      <LogError log={log} ko={ko} />
      {log.environmentId ? (
        <ExperimentLogMigrationBanner
          key={`${log.environmentId}:${projectKey}`}
          environmentId={log.environmentId}
          projectKey={projectKey}
          pending={unmigrated}
          ko={ko}
          onMigrated={log.reload}
        />
      ) : null}
      <CollapsibleRegion open={adding}>
        <AddMemoryForm
          projectKey={projectKey}
          ko={ko}
          putEntry={log.putEntry}
          onDone={(saved) => {
            setAdding(false);
            if (!saved) return;
            setFilter("all");
            setSearch("");
          }}
        />
      </CollapsibleRegion>
      {editForm && !editedRowShown ? (
        <div className="border-y border-border/60 py-4">{editForm}</div>
      ) : null}
      {!log.loaded ? (
        log.error === null ? (
          <p role="status" className="py-2 text-sm text-muted-foreground">
            {ko ? "실험 기록을 불러오고 있어요." : "Loading the experiment log."}
          </p>
        ) : null
      ) : entries.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground">
          {ko
            ? "아직 저장한 실험이 없어요. 기록을 추가하면 다음 연구 설계에 참고해요."
            : "No experiments saved yet. Records you add inform the next study design."}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <ToggleGroup
              aria-label={ko ? "판정으로 거르기" : "Filter by verdict"}
              value={[filter]}
              onValueChange={([next]) => {
                const chosen = FILTERS.find((option) => option.value === next);
                if (chosen) setFilter(chosen.value);
              }}
            >
              {FILTERS.map((option) => (
                <Toggle key={option.value} value={option.value}>
                  {ko ? option.ko : option.en}
                </Toggle>
              ))}
            </ToggleGroup>
            <ToggleGroup
              aria-label={ko ? "보기 방식" : "View"}
              value={[view]}
              onValueChange={([next]) => {
                const chosen = VIEWS.find((option) => option.value === next);
                if (chosen) setView(chosen.value);
              }}
            >
              {VIEWS.map((option) => (
                <Toggle key={option.value} value={option.value}>
                  {ko ? option.ko : option.en}
                </Toggle>
              ))}
            </ToggleGroup>
            <div className="min-w-40 flex-1">
              <Input
                type="search"
                size="compact"
                aria-label={ko ? "실험 기록 검색" : "Search experiment log"}
                placeholder={ko ? "제목, 결과, 메모 검색" : "Search titles, results, notes"}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </div>
          {visible.length === 0 ? (
            <p role="status" className="py-2 text-sm text-muted-foreground">
              {ko ? "조건에 맞는 기록이 없어요." : "No memories match."}
            </p>
          ) : view === "timeline" ? (
            <DecisionFlowView entries={visible} allEntries={entries} ko={ko} onUseInChat={insert} />
          ) : (
            <ol className="divide-y divide-border/60">
              {visible.map((entry) =>
                entry.id === edit?.base.id ? (
                  <li key={entry.id} className="flex min-w-0 py-4">
                    {editForm}
                  </li>
                ) : (
                  <ExperimentMemoryRow
                    key={entry.id}
                    entry={entry}
                    ko={ko}
                    showOrigin={log.mode === "server"}
                    putEntry={log.putEntry}
                    setDeleted={log.setDeleted}
                    onUse={() => insert(formatExperimentMemoryPromptBlock([entry], ko))}
                    onEdit={edit ? undefined : () => setEdit(startMemoryEdit(entry))}
                  />
                ),
              )}
            </ol>
          )}
        </>
      )}
    </section>
  );
}
