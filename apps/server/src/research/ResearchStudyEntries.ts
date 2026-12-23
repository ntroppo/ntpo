import { ResearchStudyEntryInput, ResearchError } from "@ntpo/contracts";
import { canonicalJson } from "@ntpo/shared/researchDirectionContext";
import * as Schema from "effect/Schema";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import type { AuthenticatedSession } from "../auth/EnvironmentAuth.ts";
import { directPersonSession } from "./ResearchPersonAdmission.ts";
import { nowMs, strict, toResearchError } from "./researchStudyFlowModel.ts";
import { getStudyStateForSession, writeEntry } from "./ResearchStudyFlow.ts";
const decodeInput = Schema.decodeEffect(ResearchStudyEntryInput);
export const appendEntryForSession = Effect.fn("ResearchStudy.appendEntry")(function* (
  session: AuthenticatedSession | null,
  raw: typeof ResearchStudyEntryInput.Type,
) {
  const { projectId, studyId, ...entry } = yield* decodeInput(raw, strict);
  const person = yield* directPersonSession(session);
  const sql = yield* SqlClient.SqlClient;
  return yield* sql.withTransaction(
    Effect.gen(function* () {
      const current = yield* getStudyStateForSession(person, projectId, studyId);
      if (
        !current.study ||
        !entry.text.trim() ||
        entry.kind === "branch" ||
        entry.kind === "question" ||
        entry.entryId === "parent" ||
        entry.entryId === "initial" ||
        (entry.runId && !current.runs.some((r) => r.runId === entry.runId))
      )
        return yield* new ResearchError({ reason: "invalid", message: "Invalid journal entry." });
      const existing = current.journal?.find((e) => e.entryId === entry.entryId);
      if (existing) {
        if (canonicalJson(existing) !== canonicalJson({ ...entry, createdAt: existing.createdAt }))
          return yield* new ResearchError({
            reason: "state_conflict",
            message: "Entry already exists.",
          });
        return current;
      }
      const createdAt = yield* nowMs;
      yield* writeEntry(studyId, { ...entry, createdAt });
      return yield* getStudyStateForSession(person, projectId, studyId);
    }),
  );
}, Effect.mapError(toResearchError));
