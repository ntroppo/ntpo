import { type FormEvent, useState } from "react";

import { useInsertIntoComposer } from "~/components/chat/useInsertIntoComposer";
import { PlusIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Switch } from "~/components/ui/switch";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { cn } from "~/lib/utils";
import { useResearchLocale } from "../i18n";
import { DecisionFlowView } from "./DecisionFlowView";
import { ExperimentMemoryFields } from "./ExperimentMemoryFields";
import {
  type ExperimentMemoryEntry,
  type ExperimentVerdict,
  formatExperimentMemoryPromptBlock,
} from "./experimentMemoryModel";
import { ExperimentMemoryRow } from "./ExperimentMemoryRow";
import { selectProjectExperimentMemories, useExperimentMemoryStore } from "./experimentMemoryStore";
import { ExperimentMemorySync, type SyncExperimentMemory } from "./ExperimentMemorySync";
import { memoryFormValues, memoryInputFrom } from "./memoryFormValues";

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

function AddMemoryForm({
  projectKey,
  ko,
  onDone,
}: {
  readonly projectKey: string;
  readonly ko: boolean;
  readonly onDone: (saved: boolean) => void;
}) {
  const [values, setValues] = useState(() => memoryFormValues());
  const save = (event: FormEvent) => {
    event.preventDefault();
    const store = useExperimentMemoryStore.getState();
    // On failure the form keeps what was typed and the store's error banner explains why.
    if (store.addEntry(memoryInputFrom(values, { projectKey }))) onDone(true);
  };
  return (
    <form
      onSubmit={save}
      aria-label={ko ? "새 실험 기록" : "New experiment record"}
      className="space-y-3 border-y border-border/60 py-4"
    >
      <ExperimentMemoryFields values={values} onChange={setValues} ko={ko} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => onDone(false)}>
          {ko ? "취소" : "Cancel"}
        </Button>
        <Button type="submit" size="sm" disabled={!values.title.trim()}>
          {ko ? "저장" : "Save"}
        </Button>
      </div>
    </form>
  );
}

export function ExperimentMemoryTimeline({
  projectKey,
  onUseInChat,
  onSyncRepo,
  inReport = false,
}: {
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
  const saveError = useExperimentMemoryStore((state) => state.saveError);
  const autoInject = useExperimentMemoryStore((state) => state.isAutoInjectEnabled(projectKey));
  const entries = selectProjectExperimentMemories(
    useExperimentMemoryStore((state) => state.entries),
    projectKey,
  );
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState<ExperimentVerdict | "all">("all");
  const [view, setView] = useState<(typeof VIEWS)[number]["value"]>("list");
  const [search, setSearch] = useState("");
  // Deleting the last memory must not take the section away under the pointer.
  const [shown, setShown] = useState(!inReport);
  if (!shown && entries.length > 0) setShown(true);
  if (!shown && entries.length === 0) return null;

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

  return (
    <section
      aria-label={heading}
      className={cn("min-w-0 space-y-3", inReport && "border-t border-border/60 pt-4")}
    >
      <h4 className="text-section font-semibold">{heading}</h4>
      <div className="flex flex-wrap items-center gap-2">
        <label className="me-auto inline-flex items-center gap-2 text-sm">
          {ko ? "자동 참고" : "Use automatically"}
          <Switch
            size="sm"
            checked={autoInject}
            onCheckedChange={(enabled) =>
              useExperimentMemoryStore.getState().setAutoInject(projectKey, enabled)
            }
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
          <ExperimentMemorySync entries={entries} onSyncRepo={onSyncRepo} ko={ko} />
        ) : null}
      </div>
      {saveError ? (
        <p
          role="alert"
          className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive-foreground"
        >
          {ko
            ? "브라우저 저장 공간이 부족해서 마지막 변경을 저장하지 못했어요. 필요 없는 기록을 삭제한 뒤 다시 시도해 주세요."
            : "Browser storage is full, so the last change was not saved. Delete memories you no longer need, then try again."}
        </p>
      ) : null}
      {adding ? (
        <AddMemoryForm
          projectKey={projectKey}
          ko={ko}
          onDone={(saved) => {
            setAdding(false);
            if (!saved) return;
            setFilter("all");
            setSearch("");
          }}
        />
      ) : null}
      {entries.length === 0 ? (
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
              {visible.map((entry) => (
                <ExperimentMemoryRow
                  key={entry.id}
                  entry={entry}
                  ko={ko}
                  onUse={() => insert(formatExperimentMemoryPromptBlock([entry], ko))}
                />
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  );
}
