import * as Schema from "effect/Schema";

import { AuthGrantScope } from "./auth.ts";
import { AuthSessionId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { RuntimeMode } from "./providerPolicy.ts";
import { PenId } from "./penSettings.ts";

export const NTPO_RUNTIME_SESSION_PATH = "/.well-known/ntpo/runtime/session";

const RuntimeCredentialTtl = TrimmedNonEmptyString.check(Schema.isMaxLength(32));
const RuntimeCredentialLabel = TrimmedNonEmptyString.check(Schema.isMaxLength(200));

export const RuntimeSessionRequest = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("pen-member-session"),
    nodeId: PenId,
    scopes: Schema.NonEmptyArray(AuthGrantScope),
    ttl: RuntimeCredentialTtl,
    label: Schema.optionalKey(RuntimeCredentialLabel),
  }),
  Schema.Struct({
    kind: Schema.Literal("session"),
    subject: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
    scopes: Schema.NonEmptyArray(AuthGrantScope),
    ttl: RuntimeCredentialTtl,
    label: Schema.optionalKey(RuntimeCredentialLabel),
    runtimeModeCeiling: Schema.optionalKey(RuntimeMode),
  }),
  Schema.Struct({
    kind: Schema.Literal("revoke"),
    sessionId: AuthSessionId,
  }),
  Schema.Struct({
    kind: Schema.Literal("pairing"),
    ttl: Schema.optionalKey(RuntimeCredentialTtl),
    label: Schema.optionalKey(RuntimeCredentialLabel),
  }),
]);
export type RuntimeSessionRequest = typeof RuntimeSessionRequest.Type;

export const RuntimeSessionRevokeResult = Schema.Struct({
  sessionId: AuthSessionId,
  revoked: Schema.Boolean,
});
export type RuntimeSessionRevokeResult = typeof RuntimeSessionRevokeResult.Type;
