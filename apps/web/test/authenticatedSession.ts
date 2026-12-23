import { AuthStandardClientScopes } from "@ntpo/contracts";

import { stubGlobal } from "./render";

export function installAuthenticatedSession(): Disposable {
  const originalFetch = globalThis.fetch;
  return stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    if (url.origin === window.location.origin && url.pathname === "/api/auth/session") {
      return Promise.resolve(
        Response.json({
          authenticated: true,
          auth: {
            policy: "loopback-browser",
            bootstrapMethods: ["one-time-token"],
            sessionMethods: ["browser-session-cookie"],
            sessionCookieName: "ntpo_session",
          },
          scopes: AuthStandardClientScopes,
          sessionMethod: "browser-session-cookie",
        }),
      );
    }
    return originalFetch(input, init);
  });
}
