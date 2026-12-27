import * as Schema from "effect/Schema";
import { PositiveInt, ProjectId, ThreadId } from "./baseSchemas.ts";
import { StudyKey } from "./researchStudy.ts";

export const EXPERIMENT_LOG_MAX_ENTRIES_PER_PROJECT = 2000;
export const EXPERIMENT_LOG_IMPORT_BATCH_LIMIT = 50;

export const ExperimentLogVerdict = Schema.Literals(["success", "failure", "hold"]);
export type ExperimentLogVerdict = typeof ExperimentLogVerdict.Type;

const experimentFields = {
  verdict: ExperimentLogVerdict,
  doNotRetry: Schema.Boolean,
  title: Schema.String,
  hypothesis: Schema.optionalKey(Schema.String),
  change: Schema.optionalKey(Schema.String),
  result: Schema.optionalKey(Schema.String),
  lesson: Schema.optionalKey(Schema.String),
  serverLabel: Schema.optionalKey(Schema.String),
  studyId: Schema.optionalKey(StudyKey),
  runId: Schema.optionalKey(StudyKey),
  threadId: Schema.optionalKey(ThreadId),
};

export const ExperimentLogEntry = Schema.Struct({
  entryId: Schema.String,
  projectId: ProjectId,
  revision: PositiveInt,
  ...experimentFields,
  measured: Schema.Boolean,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  deletedAt: Schema.optionalKey(Schema.String),
});
export type ExperimentLogEntry = typeof ExperimentLogEntry.Type;

export const ExperimentLogSettings = Schema.Struct({
  projectId: ProjectId,
  autoInject: Schema.Boolean,
});
export type ExperimentLogSettings = typeof ExperimentLogSettings.Type;

export const ExperimentLogListInput = Schema.Struct({ projectId: ProjectId });
export type ExperimentLogListInput = typeof ExperimentLogListInput.Type;

export const ExperimentLogListResult = Schema.Struct({
  entries: Schema.Array(ExperimentLogEntry),
  settings: ExperimentLogSettings,
});
export type ExperimentLogListResult = typeof ExperimentLogListResult.Type;

export const ExperimentLogPutInput = Schema.Struct({
  entryId: Schema.optionalKey(Schema.String),
  projectId: ProjectId,
  expectedRevision: Schema.optionalKey(PositiveInt),
  ...experimentFields,
});
export type ExperimentLogPutInput = typeof ExperimentLogPutInput.Type;

export const ExperimentLogPutResult = Schema.Struct({
  entry: ExperimentLogEntry,
  conflict: Schema.optionalKey(Schema.Boolean),
});
export type ExperimentLogPutResult = typeof ExperimentLogPutResult.Type;

export const ExperimentLogSetDeletedInput = Schema.Struct({
  entryId: Schema.String,
  projectId: ProjectId,
  deleted: Schema.Boolean,
  expectedRevision: PositiveInt,
});
export type ExperimentLogSetDeletedInput = typeof ExperimentLogSetDeletedInput.Type;

export const ExperimentLogSetDeletedResult = ExperimentLogPutResult;
export type ExperimentLogSetDeletedResult = typeof ExperimentLogSetDeletedResult.Type;

export const ExperimentLogSettingsSetInput = ExperimentLogSettings;
export type ExperimentLogSettingsSetInput = typeof ExperimentLogSettingsSetInput.Type;

export const ExperimentLogSettingsSetResult = Schema.Struct({ settings: ExperimentLogSettings });
export type ExperimentLogSettingsSetResult = typeof ExperimentLogSettingsSetResult.Type;

export const ExperimentLogImportEntry = Schema.Struct({
  entryId: Schema.String,
  ...experimentFields,
  createdAt: Schema.String,
});
export type ExperimentLogImportEntry = typeof ExperimentLogImportEntry.Type;

export const ExperimentLogImportInput = Schema.Struct({
  projectId: ProjectId,
  entries: Schema.Array(ExperimentLogImportEntry).check(
    Schema.isMaxLength(EXPERIMENT_LOG_IMPORT_BATCH_LIMIT),
  ),
  autoInject: Schema.optionalKey(Schema.Boolean),
});
export type ExperimentLogImportInput = typeof ExperimentLogImportInput.Type;

export const ExperimentLogImportResult = Schema.Struct({
  importedIds: Schema.Array(Schema.String),
  skippedIds: Schema.Array(Schema.String),
  rejected: Schema.Array(Schema.Struct({ entryId: Schema.String, reason: Schema.String })),
});
export type ExperimentLogImportResult = typeof ExperimentLogImportResult.Type;
