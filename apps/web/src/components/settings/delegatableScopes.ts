import {
  AuthHubProxyScope,
  type AuthEnvironmentScope,
  type AuthSessionState,
} from "@ntpo/contracts";

/** What this session may put on a new pairing: its own scopes. Hub access is never handed on. */
export function delegatableScopes(
  session: AuthSessionState | null,
): ReadonlyArray<AuthEnvironmentScope> {
  const held = session?.authenticated ? (session.permissions ?? session.scopes ?? []) : [];
  return held.filter((scope) => scope !== AuthHubProxyScope);
}
