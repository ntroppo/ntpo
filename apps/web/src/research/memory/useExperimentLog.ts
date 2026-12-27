import { RegistryContext } from "@effect/atom-react";
import {
  type AtomCommand,
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@ntpo/client-runtime/state/runtime";
import {
  EnvironmentId,
  type ExperimentLogEntry,
  type ExperimentLogImportInput,
  type ExperimentLogImportResult,
  type ExperimentLogPutInput,
  type ExperimentLogPutResult,
  ProjectId,
  ThreadId,
} from "@ntpo/contracts";
import type { AtomRegistry } from "effect/reactivity";
import { use, useContext, useState, useSyncExternalStore } from "react";

import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { useServerConfigs } from "~/state/entities";
import { environmentServerConfigsAtom } from "~/state/server";
import { classifyResearchFailure, type ResearchFailure, type ResearchResult } from "../client";
import { ResearchHost } from "../context";
import { environmentResearchClient } from "../environmentClient";
import { type ResearchMessages, useResearchLocale, useResearchText } from "../i18n";
import { type Resource, resourceFor, type ResourceState } from "../resource";
import { researchRpc } from "../rpc";
import { failureText } from "../ui";
import { type ExperimentMemoryEntry, newestFirst } from "./experimentMemoryModel";
import { selectProjectExperimentMemories, useExperimentMemoryStore } from "./experimentMemoryStore";

/** Extends the local record, so views written for the local store take it as it is. */
export interface ExperimentLogEntryView extends ExperimentMemoryEntry {
  /** Same value as `id`. */
  readonly entryId: string;
  /** Same value as `projectKey`. */
  readonly projectId: string;
  /** Always 1 for a record kept in this browser, which has no revisions. */
  readonly revision: number;
  /** Only a server can tell that the linked run measured a value. */
  readonly measured: boolean;
  readonly studyId?: string;
  readonly runId?: string;
  readonly updatedAt?: string;
  readonly deletedAt?: string;
}

/**
 * Replaces the whole record, so an edit starts from the entry: `{ ...entry, title, expectedRevision }`.
 * Pass the revision the person was looking at, not the latest one, or a conflict goes unnoticed.
 */
export interface ExperimentLogPut extends Omit<
  ExperimentMemoryEntry,
  "id" | "projectKey" | "createdAt"
> {
  readonly entryId?: string;
  readonly expectedRevision?: number;
  /** The browser store has no place for study and run links and leaves them out. */
  readonly studyId?: string;
  readonly runId?: string;
}

export interface ExperimentLogSetDeleted {
  readonly entryId: string;
  readonly deleted: boolean;
  readonly expectedRevision: number;
}

type WriteFailure = { readonly ok: false; readonly conflict: false; readonly error: string };
export type ExperimentLogWriteResult =
  | { readonly ok: true; readonly entry: ExperimentLogEntryView }
  /** Nothing was written. `latest` is what the server holds. */
  | { readonly ok: false; readonly conflict: true; readonly latest: ExperimentLogEntryView }
  | WriteFailure;
export type ExperimentLogSettingResult = { readonly ok: true } | WriteFailure;

export interface ExperimentLogActions {
  readonly putEntry: (input: ExperimentLogPut) => Promise<ExperimentLogWriteResult>;
  /** To undo, pass the returned entry's revision with `deleted: false`. */
  readonly setDeleted: (input: ExperimentLogSetDeleted) => Promise<ExperimentLogWriteResult>;
  readonly setAutoInject: (enabled: boolean) => Promise<ExperimentLogSettingResult>;
}

export interface ExperimentLogState extends ExperimentLogActions {
  readonly mode: "server" | "local";
  /** The server that holds the log, or null when this browser does. */
  readonly environmentId: EnvironmentId | null;
  /** True until the first answer. A later refresh keeps the entries on screen instead. */
  readonly loading: boolean;
  /** False while `entries` is empty only because no read has succeeded yet. */
  readonly loaded: boolean;
  /** The latest read failed, so `entries` may be out of date. */
  readonly readFailed: boolean;
  /** The last failed read or write. Entries already loaded stay in `entries`. */
  readonly error: string | null;
  readonly errorSource: "read" | "write" | null;
  /** Newest first, without deleted entries. */
  readonly entries: ReadonlyArray<ExperimentLogEntryView>;
  /** On until the project's own choice is known. */
  readonly autoInject: boolean;
  /** Resolves to what was just read, or null when the read failed. */
  readonly reload: () => Promise<ExperimentLogSnapshot | null>;
}

export interface ExperimentLogSnapshot {
  readonly entries: ReadonlyArray<ExperimentLogEntryView>;
  readonly autoInject: boolean;
}

const failed = (error: string): WriteFailure => ({ ok: false, conflict: false, error });

function serverEntryView(entry: ExperimentLogEntry): ExperimentLogEntryView {
  return { ...entry, id: entry.entryId, projectKey: entry.projectId };
}

function localEntryView(entry: ExperimentMemoryEntry): ExperimentLogEntryView {
  return {
    ...entry,
    entryId: entry.id,
    projectId: entry.projectKey,
    revision: 1,
    measured: false,
  };
}

function describeFailure(text: ResearchMessages, failure: ResearchFailure): string {
  const summary = failureText(text, failure);
  return failure.kind === "research" && failure.message
    ? `${summary} ${text.serverSaid}: ${failure.message}`
    : summary;
}

async function call<Input, Output>(
  registry: AtomRegistry.AtomRegistry,
  environmentId: EnvironmentId,
  command: AtomCommand<
    { readonly environmentId: EnvironmentId; readonly input: Input },
    Output,
    unknown
  >,
  input: Input,
): Promise<ResearchResult<Output>> {
  const result = await runAtomCommand(
    registry,
    command,
    { environmentId, input },
    { reportFailure: false },
  );
  if (result._tag === "Success") return { ok: true, value: result.value };
  if (isAtomCommandInterrupted(result)) return { ok: false, failure: { kind: "interrupted" } };
  return { ok: false, failure: classifyResearchFailure(squashAtomCommandFailure(result)) };
}

function serverPutInput(projectId: ProjectId, input: ExperimentLogPut): ExperimentLogPutInput {
  const filled = (value: string | undefined) => value?.trim() || undefined;
  const hypothesis = filled(input.hypothesis);
  const change = filled(input.change);
  const result = filled(input.result);
  const lesson = filled(input.lesson);
  const serverLabel = filled(input.serverLabel);
  const studyId = filled(input.studyId);
  const runId = filled(input.runId);
  const threadId = filled(input.threadId);
  return {
    projectId,
    verdict: input.verdict,
    doNotRetry: input.doNotRetry,
    title: input.title.trim(),
    ...(input.entryId !== undefined && { entryId: input.entryId }),
    ...(input.expectedRevision !== undefined && { expectedRevision: input.expectedRevision }),
    ...(hypothesis && { hypothesis }),
    ...(change && { change }),
    ...(result && { result }),
    ...(lesson && { lesson }),
    ...(serverLabel && { serverLabel }),
    ...(studyId && { studyId }),
    ...(runId && { runId }),
    ...(threadId && { threadId: ThreadId.make(threadId) }),
  };
}

interface ServerLogSnapshot extends ExperimentLogSnapshot {
  readonly deletedRevisions: ReadonlyMap<string, number>;
}

function withEntry(
  snapshot: ServerLogSnapshot,
  entry: ExperimentLogEntryView,
  restoring: boolean,
): ServerLogSnapshot {
  const { entries, deletedRevisions } = snapshot;
  const deletedRevision = deletedRevisions.get(entry.id);
  if (deletedRevision !== undefined && entry.revision <= deletedRevision) return snapshot;
  const known = entries.find((candidate) => candidate.id === entry.id);
  if (known && known.revision > entry.revision) return snapshot;
  if (deletedRevision !== undefined && entry.deletedAt === undefined && !restoring) return snapshot;
  const others = entries.filter((candidate) => candidate.id !== entry.id);
  if (entry.deletedAt !== undefined) {
    return {
      ...snapshot,
      entries: others,
      deletedRevisions: new Map(deletedRevisions).set(entry.id, entry.revision),
    };
  }
  const next = [entry, ...others].toSorted((a, b) =>
    a.createdAt === b.createdAt ? 0 : a.createdAt < b.createdAt ? 1 : -1,
  );
  if (deletedRevision === undefined) return { ...snapshot, entries: next };
  const remaining = new Map(deletedRevisions);
  remaining.delete(entry.id);
  return { ...snapshot, entries: next, deletedRevisions: remaining };
}

/** Every view of one project shares this, so a change in one shows in the others. */
export function serverExperimentLogResource(
  registry: AtomRegistry.AtomRegistry,
  environmentId: EnvironmentId,
  projectId: string,
): Resource<ServerLogSnapshot> {
  const owner = environmentResearchClient(registry, environmentId);
  const load = async (): Promise<ResearchResult<ServerLogSnapshot>> => {
    const listed = await call(registry, environmentId, researchRpc.experimentLogList, {
      projectId: ProjectId.make(projectId),
    });
    if (listed.ok) {
      const { entries, settings } = listed.value;
      // Only a list accepted by the resource's request gate can retire a deletion.
      const deletedRevisions = new Map(resource.getSnapshot().value?.deletedRevisions);
      const visible: ExperimentLogEntryView[] = [];
      for (const entry of entries) {
        const deleted = deletedRevisions.get(entry.entryId);
        if (deleted !== undefined) {
          if (entry.revision <= deleted) continue;
          deletedRevisions.delete(entry.entryId);
        }
        visible.push(serverEntryView(entry));
      }
      return {
        ok: true,
        value: { entries: visible, autoInject: settings.autoInject, deletedRevisions },
      };
    }
    // A resource drops an interruption without a trace, which would read as loading forever.
    return listed.failure.kind === "interrupted"
      ? { ok: false, failure: { kind: "unavailable", message: "" } }
      : listed;
  };
  const resource = resourceFor(owner, `experiment-log:${projectId}`, load);
  return resource;
}

export function serverExperimentLogActions(input: {
  readonly registry: AtomRegistry.AtomRegistry;
  readonly environmentId: EnvironmentId;
  readonly projectId: string;
  readonly text: ResearchMessages;
}): ExperimentLogActions {
  const { registry, environmentId, text } = input;
  const projectId = ProjectId.make(input.projectId);
  const resource = serverExperimentLogResource(registry, environmentId, input.projectId);

  const apply = (change: (snapshot: ServerLogSnapshot) => ServerLogSnapshot) => {
    const { value, loading } = resource.getSnapshot();
    if (value) {
      const next = change(value);
      if (next === value) return;
      resource.set(next);
    }
    // `set` discards a read in flight, and that read may predate this write anyway.
    if (!value || loading) void resource.refresh();
  };
  const written = (
    result: ResearchResult<ExperimentLogPutResult>,
    restoring = false,
  ): ExperimentLogWriteResult => {
    if (!result.ok) return failed(describeFailure(text, result.failure));
    const entry = serverEntryView(result.value.entry);
    apply((snapshot) => withEntry(snapshot, entry, restoring && !result.value.conflict));
    return result.value.conflict === true
      ? { ok: false, conflict: true, latest: entry }
      : { ok: true, entry };
  };

  return {
    putEntry: async (entry) =>
      written(
        await call(
          registry,
          environmentId,
          researchRpc.experimentLogPut,
          serverPutInput(projectId, entry),
        ),
      ),
    setDeleted: async ({ entryId, deleted, expectedRevision }) =>
      written(
        await call(registry, environmentId, researchRpc.experimentLogSetDeleted, {
          projectId,
          entryId,
          deleted,
          expectedRevision,
        }),
        !deleted,
      ),
    setAutoInject: async (autoInject) => {
      const result = await call(registry, environmentId, researchRpc.experimentLogSettingsSet, {
        projectId,
        autoInject,
      });
      if (!result.ok) return failed(describeFailure(text, result.failure));
      const { settings } = result.value;
      apply((snapshot) => ({ ...snapshot, autoInject: settings.autoInject }));
      return { ok: true };
    },
  };
}

/** Rejects with a message for the person, which `runExperimentLogMigration` reports per batch. */
export async function importExperimentLogBatch(
  registry: AtomRegistry.AtomRegistry,
  text: ResearchMessages,
  { environmentId, ...input }: ExperimentLogImportInput & { readonly environmentId: EnvironmentId },
): Promise<ExperimentLogImportResult> {
  const result = await call(registry, environmentId, researchRpc.experimentLogImport, input);
  if (!result.ok) throw new Error(describeFailure(text, result.failure));
  return result.value;
}

const localSaveErrorText = (ko: boolean) =>
  ko
    ? "브라우저에 저장하지 못해서 마지막 변경을 반영하지 않았어요. 저장 공간이 부족하거나 사이트 데이터가 차단됐는지 확인해 주세요."
    : "The browser could not save, so the last change was not applied. Check that storage is not full and site data is allowed.";

const MAX_LOCAL_UNDO = 50;
/** The browser store deletes for good, so this page keeps what an undo needs. */
const removedLocally = new Map<string, ExperimentMemoryEntry>();

export function localExperimentLogActions(
  projectKey: string,
  text: ResearchMessages,
  ko: boolean,
): ExperimentLogActions {
  const notSaved = localSaveErrorText(ko);
  const store = useExperimentMemoryStore;
  const find = (id: string) =>
    store.getState().entries.find((entry) => entry.id === id && entry.projectKey === projectKey);
  const stored = (id: string): ExperimentLogWriteResult => {
    const entry = find(id);
    return entry ? { ok: true, entry: localEntryView(entry) } : failed(text.reason.not_found);
  };

  // `addEntry` would give the record a new ID and date; an empty patch saves it as it was.
  const restore = (entry: ExperimentMemoryEntry): ExperimentLogWriteResult => {
    const { entries, updateEntry } = store.getState();
    store.setState({ entries: newestFirst([entry, ...entries]) });
    if (!updateEntry(entry.id, {})) {
      store.setState({ entries });
      return failed(notSaved);
    }
    removedLocally.delete(entry.id);
    return stored(entry.id);
  };

  return {
    putEntry: async (input) => {
      if (!input.title.trim()) return failed(text.reason.invalid);
      const fields = {
        verdict: input.verdict,
        doNotRetry: input.doNotRetry,
        title: input.title,
        hypothesis: input.hypothesis ?? "",
        change: input.change ?? "",
        result: input.result ?? "",
        lesson: input.lesson ?? "",
        serverLabel: input.serverLabel ?? "",
        threadId: input.threadId ?? "",
      };
      const { addEntry, updateEntry } = store.getState();
      if (input.entryId === undefined) {
        const added = addEntry({ ...fields, projectKey });
        return added ? stored(added.id) : failed(notSaved);
      }
      if (!find(input.entryId)) return failed(text.reason.not_found);
      return updateEntry(input.entryId, fields) ? stored(input.entryId) : failed(notSaved);
    },
    setDeleted: async ({ entryId, deleted }) => {
      const entry = find(entryId);
      const removed = removedLocally.get(entryId);
      if (!deleted) {
        if (entry) return stored(entryId);
        return removed?.projectKey === projectKey
          ? restore(removed)
          : failed(text.reason.not_found);
      }
      if (!entry) return failed(text.reason.not_found);
      if (!store.getState().removeEntry(entryId)) return failed(notSaved);
      removedLocally.set(entryId, entry);
      const oldest = removedLocally.keys().next().value;
      if (removedLocally.size > MAX_LOCAL_UNDO && oldest !== undefined) {
        removedLocally.delete(oldest);
      }
      return {
        ok: true,
        entry: { ...localEntryView(entry), deletedAt: new Date().toISOString() },
      };
    },
    setAutoInject: async (enabled) =>
      store.getState().setAutoInject(projectKey, enabled) ? { ok: true } : failed(notSaved),
  };
}

/** False until the server's config arrives, and on servers without the experiment log. */
export function supportsServerExperimentLog(environmentId: EnvironmentId | undefined): boolean {
  if (environmentId === undefined) return false;
  const configs = appAtomRegistry.get(environmentServerConfigsAtom);
  return configs.get(environmentId)?.experimentLog === true;
}

const IDLE: ResourceState<ExperimentLogSnapshot> = { value: null, failure: null, loading: false };
const noSubscription = () => () => {};
const idleSnapshot = () => IDLE;

export function useExperimentLog(input: {
  /** Defaults to the server the surrounding research views belong to. */
  readonly environmentId?: EnvironmentId | undefined;
  /** Without a project the log is empty and nothing is read. */
  readonly projectId: string | undefined;
}): ExperimentLogState {
  const host = use(ResearchHost);
  const environmentId =
    input.environmentId ?? (host === undefined ? undefined : EnvironmentId.make(host));
  const projectId = input.projectId ?? "";
  const registry = useContext(RegistryContext);
  const text = useResearchText();
  const ko = useResearchLocale() === "ko";
  const configs = useServerConfigs();
  const serverId =
    projectId && environmentId !== undefined && configs.get(environmentId)?.experimentLog === true
      ? environmentId
      : null;
  const resource =
    serverId === null ? null : serverExperimentLogResource(registry, serverId, projectId);
  const server = useSyncExternalStore(
    resource?.subscribe ?? noSubscription,
    resource?.getSnapshot ?? idleSnapshot,
    resource?.getSnapshot ?? idleSnapshot,
  );
  const localEntries = useExperimentMemoryStore((state) => state.entries);
  const localAutoInject = useExperimentMemoryStore((state) => state.isAutoInjectEnabled(projectId));
  const localSaveError = useExperimentMemoryStore((state) => state.saveError);

  const scope = `${serverId ?? "local"}:${projectId}`;
  const [writeError, setWriteError] = useState<{ scope: string; message: string } | null>(null);
  const clearWriteError = () => setWriteError((last) => (last?.scope === scope ? null : last));
  const track = async <A extends ExperimentLogWriteResult | ExperimentLogSettingResult>(
    write: Promise<A>,
  ): Promise<A> => {
    const result = await write;
    if ("error" in result) setWriteError({ scope, message: result.error });
    else clearWriteError();
    return result;
  };

  const actions =
    serverId === null
      ? localExperimentLogActions(projectId, text, ko)
      : serverExperimentLogActions({ registry, environmentId: serverId, projectId, text });
  const reload = async () => {
    if (resource === null) {
      const { entries, saveError, retrySave, isAutoInjectEnabled } =
        useExperimentMemoryStore.getState();
      if (!saveError || retrySave()) clearWriteError();
      return {
        entries: selectProjectExperimentMemories(entries, projectId).map(localEntryView),
        autoInject: isAutoInjectEnabled(projectId),
      };
    }
    const result = await resource.refresh();
    if (!result.ok) return null;
    clearWriteError();
    return result.value;
  };
  useLiveRefresh(resource === null ? null : () => void resource.refresh(), {
    enabled: resource !== null,
    key: `experiment-log:${scope}`,
  });

  const localError = serverId === null && localSaveError ? localSaveErrorText(ko) : null;
  const lastWriteError = writeError?.scope === scope ? writeError.message : localError;
  const readError = server.failure && describeFailure(text, server.failure);
  return {
    mode: serverId === null ? "local" : "server",
    environmentId: serverId,
    loaded: serverId === null || server.value !== null,
    readFailed: readError !== null,
    loading: serverId !== null && !server.value && (server.loading || !server.failure),
    error: lastWriteError ?? readError,
    errorSource: lastWriteError !== null ? "write" : readError !== null ? "read" : null,
    entries:
      serverId === null
        ? selectProjectExperimentMemories(localEntries, projectId).map(localEntryView)
        : (server.value?.entries ?? []),
    autoInject: serverId === null ? localAutoInject : (server.value?.autoInject ?? true),
    reload,
    putEntry: (entry) => track(actions.putEntry(entry)),
    setDeleted: (change) => track(actions.setDeleted(change)),
    setAutoInject: (enabled) => track(actions.setAutoInject(enabled)),
  };
}
