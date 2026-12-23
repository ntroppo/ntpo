import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { HttpServerResponse } from "effect/http";
import type { AuthenticatedSession } from "./EnvironmentAuth.ts";
import * as HubConnectAccess from "./HubConnectAccess.ts";
import * as SessionStore from "./SessionStore.ts";

export const SocketSession = Context.Reference<AuthenticatedSession | null>(
  "ntpo/auth/SocketSession",
  { defaultValue: () => null },
);

export const run = Effect.fn("SessionSocketLifetime.run")(function* <E, R>(
  session: AuthenticatedSession,
  socket: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
) {
  const sessions = yield* SessionStore.SessionStore;
  const access = yield* HubConnectAccess.HubConnectAccess;
  if (!HubConnectAccess.admits(session, yield* access.current)) return HttpServerResponse.empty();
  return yield* Effect.acquireUseRelease(
    sessions.markConnected(session.sessionId),
    () =>
      Effect.raceFirst(
        Effect.provideService(socket, SocketSession, session),
        Effect.raceFirst(
          access.awaitDenial(session),
          sessions.awaitInvalidation(session.sessionId),
        ).pipe(Effect.as(HttpServerResponse.empty())),
      ),
    () => sessions.markDisconnected(session.sessionId),
  );
});

export const watch = Effect.fn("SessionSocketLifetime.watch")(function* (
  session: AuthenticatedSession,
) {
  const sessions = yield* SessionStore.SessionStore;
  const access = yield* HubConnectAccess.HubConnectAccess;
  return Effect.gen(function* () {
    if (!HubConnectAccess.admits(session, yield* access.current)) return;
    yield* Effect.raceFirst(
      access.awaitDenial(session),
      sessions.awaitInvalidation(session.sessionId),
    );
  }).pipe(Effect.ignore);
});

export const guard = Effect.fn("SessionSocketLifetime.guard")(function* <E, R>(
  session: AuthenticatedSession,
  socket: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
) {
  const access = yield* HubConnectAccess.HubConnectAccess;
  if (!HubConnectAccess.admits(session, yield* access.current)) return HttpServerResponse.empty();
  const ended = yield* watch(session);
  return yield* Effect.raceFirst(socket, ended.pipe(Effect.as(HttpServerResponse.empty())));
});
