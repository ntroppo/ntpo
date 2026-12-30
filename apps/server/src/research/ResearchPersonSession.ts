import { AuthSessionId } from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as SqlClient from "effect/sql/SqlClient";
import type * as AuthSessions from "../persistence/AuthSessions.ts";
import { directPersonSession } from "./ResearchPersonAdmission.ts";

/** Subquery for the newest live session of the person who owns this machine. */
export const newestPersonSession = (sql: SqlClient.SqlClient, now: string) => sql`
  (SELECT a.session_id FROM auth_sessions a
   WHERE a.principal_kind='person'
     AND (a.method='browser-session-cookie' OR (a.method='bearer-access-token' AND a.subject='desktop-bootstrap'
       AND EXISTS(SELECT 1 FROM json_each(a.scopes) WHERE value='orchestration:read')))
     AND a.revoked_at IS NULL AND a.issued_at<=${now} AND a.expires_at>${now}
     AND a.pen_member_node IS NULL AND a.pen_mesh_id IS NULL AND a.connect_access_generation IS NULL
     AND a.subject NOT IN ('cloud-connect','reusable-dev-token','reusable-dev-token-child')
     AND EXISTS(SELECT 1 FROM json_each(a.scopes) WHERE value='orchestration:operate')
   ORDER BY a.issued_at DESC LIMIT 1)`;

export const storedPerson = Effect.fn("ResearchPersonSession.stored")(function* (
  sessions: AuthSessions.AuthSessionRepository["Service"],
  sessionId: string,
) {
  const record = yield* sessions.getById({ sessionId: AuthSessionId.make(sessionId) });
  if (Option.isNone(record)) return Option.none();
  const stored = record.value;
  return yield* directPersonSession({
    sessionId: stored.sessionId,
    subject: stored.subject,
    scopes: stored.scopes,
    method: stored.method,
    principalKind: stored.principalKind,
    expiresAt: stored.expiresAt,
    ...(stored.penBinding === null ? {} : { penBinding: stored.penBinding }),
    ...(stored.connectAccessGeneration == null
      ? {}
      : { connectAccessGeneration: stored.connectAccessGeneration }),
  }).pipe(Effect.option);
});
