// @effect-diagnostics nodeBuiltinImport:off -- inject native SQL failures at the HTTP boundary.
import * as NodeSqlite from "node:sqlite";
import { onMainListenerWeb } from "./connectionContext.testkit.ts";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  AuthTokenExchangeGrantType,
  AuthSessionState,
  AuthEnvironmentBootstrapTokenType,
  AuthAccessTokenType,
  EnvironmentHttpApi,
} from "@ntpo/contracts";
import { expect, it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as FileSystem from "effect/FileSystem";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Etag from "effect/http/Etag";
import * as HttpPlatform from "effect/http/HttpPlatform";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import * as HttpApi from "effect/http-api/HttpApi";
import * as HttpRouter from "effect/http/HttpRouter";
import { vi } from "vite-plus/test";

import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as EnvironmentAuth from "./EnvironmentAuth.ts";
import { makeDpopKey } from "./dpop.testkit.ts";
import * as ServerSecretStore from "./ServerSecretStore.ts";
import * as AuthHttp from "./http.ts";

const DEV_TOKEN = "reusable-dev-auth-token-that-is-long-enough";
class AuthTestApi extends HttpApi.make("environment").add(EnvironmentHttpApi.groups.auth) {}

const layerConfig = Layer.effect(
  ServerConfig.ServerConfig,
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    return {
      ...config,
      mode: "web",
      devUrl: new URL("http://127.0.0.1:5173"),
      devAuthToken: Redacted.make(DEV_TOKEN),
    } satisfies ServerConfig.ServerConfig["Service"];
  }),
).pipe(Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "ntpo-auth-http-test-" })));

const layerEnvironmentAuth = EnvironmentAuth.layer.pipe(
  Layer.provide(SqlitePersistence.layerMemory),
  Layer.provide(ServerSecretStore.layer),
  Layer.provide(ServerEnvironment.layerIdentity),
  Layer.provide(layerConfig),
);

const layerRoutes = HttpApiBuilder.layer(AuthTestApi).pipe(
  Layer.provide(AuthHttp.layer),
  Layer.provide(AuthHttp.layerAuthenticatedAuth),
  Layer.provideMerge(layerEnvironmentAuth),
  Layer.provide(layerConfig),
  Layer.provideMerge(
    HttpPlatform.layer.pipe(
      Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
      Layer.provideMerge(Etag.layerWeak),
    ),
  ),
  Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
);

const encodeJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));
const decodeAuthSession = Schema.decodeUnknownSync(Schema.toCodecJson(AuthSessionState));
const decodePairingCredential = Schema.decodeUnknownSync(
  Schema.Struct({ credential: Schema.String }),
);
const postJson = (path: string, body: unknown, headers?: Readonly<Record<string, string>>) =>
  new Request(`http://127.0.0.1${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: encodeJson(body),
  });

it.effect("sets the selected browser session cookies through the HTTP route", () =>
  Effect.gen(function* () {
    const random = yield* SecureRandom.SecureRandom;
    const unusedSecretStore = ServerSecretStore.ServerSecretStore.of({
      get: () => Effect.succeedNone,
      set: () => Effect.void,
      create: () => Effect.void,
      getOrCreateRandom: () => Effect.die("Not used by these routes."),
      remove: () => Effect.void,
    });
    const requestContext = Context.make(SecureRandom.SecureRandom, random).pipe(
      Context.add(ServerSecretStore.ServerSecretStore, unusedSecretStore),
    );
    return yield* Effect.acquireUseRelease(
      Effect.sync(
        () =>
          [
            onMainListenerWeb(HttpRouter.toWebHandler(layerRoutes, { disableLogger: true })),
            onMainListenerWeb(HttpRouter.toWebHandler(layerRoutes, { disableLogger: true })),
          ] as const,
      ),
      ([environmentA, environmentB]) =>
        Effect.tryPromise(async () => {
          const devResponse = await environmentA.handler(
            postJson("/api/auth/browser-session", { credential: DEV_TOKEN }),
            requestContext,
          );
          expect(devResponse.status).toBe(200);
          const retiredScopeResponse = await environmentA.handler(
            new Request("http://127.0.0.1/oauth/token", {
              method: "POST",
              body: new URLSearchParams({
                grant_type: AuthTokenExchangeGrantType,
                subject_token: DEV_TOKEN,
                subject_token_type: AuthEnvironmentBootstrapTokenType,
                requested_token_type: AuthAccessTokenType,
                scope: "review:write",
              }),
            }),
            requestContext,
          );
          expect(retiredScopeResponse.status).toBe(400);
          expect(await retiredScopeResponse.json()).toMatchObject({ reason: "invalid_scope" });

          const devCookies = devResponse.headers.getSetCookie();
          expect(devCookies.every((cookie) => !/;\s*Secure/i.test(cookie))).toBe(true);
          const tailnetResponse = await environmentA.handler(
            postJson(
              "/api/auth/browser-session",
              { credential: DEV_TOKEN },
              { host: "100.64.0.1:3773" },
            ),
            requestContext,
          );
          expect(tailnetResponse.headers.getSetCookie()).toHaveLength(devCookies.length);
          expect(
            tailnetResponse.headers.getSetCookie().every((cookie) => !/;\s*Secure/i.test(cookie)),
          ).toBe(true);
          const secureResponse = await environmentA.handler(
            postJson(
              "/api/auth/browser-session",
              { credential: DEV_TOKEN },
              { "x-forwarded-proto": "https" },
            ),
            requestContext,
          );
          expect(secureResponse.headers.getSetCookie()).toHaveLength(devCookies.length);
          expect(
            secureResponse.headers.getSetCookie().every((cookie) => /;\s*Secure/i.test(cookie)),
          ).toBe(true);
          const devCookie = devCookies.find((cookie) => cookie.startsWith("ntpo_dev_session_"));
          expect(devCookie).toContain("HttpOnly");
          expect(devCookie).toContain(`=${DEV_TOKEN};`);
          expect(devCookies).toContainEqual(
            expect.stringMatching(/^ntpo_session_[^=]*=;.*Max-Age=0/),
          );
          const devCookieHeader = devCookie?.split(";", 1)[0] ?? "";
          const environmentBSession = await environmentB.handler(
            new Request("http://127.0.0.1/api/auth/session", {
              headers: { cookie: devCookieHeader },
            }),
            requestContext,
          );
          expect(environmentBSession.status).toBe(200);
          expect(await environmentBSession.json()).toMatchObject({ authenticated: true });

          const pairingResponse = await environmentA.handler(
            postJson(
              "/api/auth/pairing-token",
              { scopes: ["orchestration:read"] },
              { cookie: devCookieHeader },
            ),
            requestContext,
          );
          expect(pairingResponse.status).toBe(200);
          const pairing = (await pairingResponse.json()) as { credential: string };
          const restrictedResponse = await environmentA.handler(
            postJson("/api/auth/browser-session", { credential: pairing.credential }),
            requestContext,
          );
          expect(restrictedResponse.status).toBe(200);
          const restrictedCookies = restrictedResponse.headers.getSetCookie();
          expect(restrictedCookies).toHaveLength(1);
          expect(restrictedCookies[0]).toMatch(/^ntpo_session_/);
          expect(restrictedCookies[0]).not.toContain("ntpo_dev_session_");
        }),
      ([environmentA, environmentB]) =>
        Effect.promise(() => Promise.all([environmentA.dispose(), environmentB.dispose()])),
    );
  }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
);

it.effect.each(["DPoP", "dpop"])("challenges a refused %s request with DPoP", (scheme) =>
  Effect.gen(function* () {
    const random = yield* SecureRandom.SecureRandom;
    const unusedSecretStore = ServerSecretStore.ServerSecretStore.of({
      get: () => Effect.succeedNone,
      set: () => Effect.void,
      create: () => Effect.void,
      getOrCreateRandom: () => Effect.die("Not used by these routes."),
      remove: () => Effect.void,
    });
    const requestContext = Context.make(SecureRandom.SecureRandom, random).pipe(
      Context.add(ServerSecretStore.ServerSecretStore, unusedSecretStore),
    );
    return yield* Effect.acquireUseRelease(
      Effect.sync(() =>
        onMainListenerWeb(HttpRouter.toWebHandler(layerRoutes, { disableLogger: true })),
      ),
      (environment) =>
        Effect.promise(async () => {
          const refused = await environment.handler(
            postJson(
              "/api/auth/pairing-token",
              { scopes: ["orchestration:read"] },
              { authorization: `${scheme} not-a-valid-token` },
            ),
            requestContext,
          );
          expect(refused.status).toBe(401);
          expect(refused.headers.get("www-authenticate")).toBe("DPoP");
        }),
      (environment) => Effect.promise(() => environment.dispose()),
    );
  }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
);

it.effect("returns the revocation error reason and trace when SQL and rollback both fail", () =>
  Effect.gen(function* () {
    const random = yield* SecureRandom.SecureRandom;
    const secretStorage = yield* Layer.build(
      ServerSecretStore.layer.pipe(Layer.provide(layerConfig)),
    );
    const requestContext = Context.add(secretStorage, SecureRandom.SecureRandom, random);
    const environment = yield* Effect.acquireRelease(
      Effect.sync(() =>
        onMainListenerWeb(HttpRouter.toWebHandler(layerRoutes, { disableLogger: true })),
      ),
      (environment) => Effect.promise(() => environment.dispose()),
    );
    const session = yield* Effect.promise(() =>
      environment.handler(
        postJson("/api/auth/browser-session", { credential: DEV_TOKEN }),
        requestContext,
      ),
    );
    expect(session.status).toBe(200);
    const cookie =
      session.headers
        .getSetCookie()
        .find((value) => value.startsWith("ntpo_dev_session_"))
        ?.split(";", 1)[0] ?? "";
    const revoke = () =>
      environment.handler(
        new Request("http://127.0.0.1/api/auth/clients/revoke-others", {
          method: "POST",
          headers: { cookie },
        }),
        requestContext,
      );
    const prepare = NodeSqlite.DatabaseSync.prototype.prepare;
    let blockRollback = true;
    let rollbacks = 0;
    using _prepare = vi
      .spyOn(NodeSqlite.DatabaseSync.prototype, "prepare")
      .mockImplementation(function (this: NodeSqlite.DatabaseSync, statement) {
        if (blockRollback && statement === "ROLLBACK") {
          rollbacks++;
          throw new Error("rollback unavailable");
        }
        if (
          blockRollback &&
          /UPDATE auth_sessions\s+SET revoked_at[\s\S]*RETURNING session_id/.test(statement)
        ) {
          throw new Error("revoke update unavailable");
        }
        return prepare.call(this, statement);
      });
    const response = yield* Effect.promise(revoke);
    expect(rollbacks).toBe(1);
    expect(response.status).toBe(500);
    expect(yield* Effect.promise(() => response.json())).toMatchObject({
      code: "internal_error",
      reason: "client_session_revoke_failed",
      traceId: expect.stringMatching(/^[0-9a-f]+$/),
    });
    blockRollback = false;
    expect((yield* Effect.promise(revoke)).status).toBe(200);
  }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
);
// The web handler runs on its own runtime, so proofs need wall-clock time.
it.live("checks token-endpoint DPoP proofs without writing replay state", () =>
  Effect.gen(function* () {
    const random = yield* SecureRandom.SecureRandom;
    const written: Array<string> = [];
    const recordingSecretStore = ServerSecretStore.ServerSecretStore.of({
      get: () => Effect.succeedNone,
      set: () => Effect.void,
      create: (name) => Effect.sync(() => void written.push(name)),
      getOrCreateRandom: () => Effect.die("Not used by these routes."),
      remove: () => Effect.void,
    });
    const requestContext = Context.make(SecureRandom.SecureRandom, random).pipe(
      Context.add(ServerSecretStore.ServerSecretStore, recordingSecretStore),
    );
    const url = "http://127.0.0.1/oauth/token";
    const key = makeDpopKey();
    const iat = Math.floor((yield* DateTime.now).epochMilliseconds / 1_000);
    const tokenRequest = (subjectToken: string, proof: string) =>
      new Request(url, {
        method: "POST",
        headers: { host: "127.0.0.1", dpop: proof },
        body: new URLSearchParams({
          grant_type: AuthTokenExchangeGrantType,
          subject_token: subjectToken,
          subject_token_type: AuthEnvironmentBootstrapTokenType,
          requested_token_type: AuthAccessTokenType,
        }),
      });
    return yield* Effect.acquireUseRelease(
      Effect.sync(() =>
        onMainListenerWeb(HttpRouter.toWebHandler(layerRoutes, { disableLogger: true })),
      ),
      (environment) =>
        Effect.promise(async () => {
          const unknownToken = await environment.handler(
            tokenRequest("not-a-pairing-token", key.sign({ method: "POST", url, token: "", iat })),
            requestContext,
          );
          expect(unknownToken.status).toBe(401);
          expect(await unknownToken.json()).not.toHaveProperty("dpopFailureReason");

          const accepted = await environment.handler(
            tokenRequest(DEV_TOKEN, key.sign({ method: "POST", url, token: "", iat })),
            requestContext,
          );
          expect(accepted.status).toBe(200);
          expect(await accepted.json()).toMatchObject({ token_type: "DPoP" });

          const proxied = await environment.handler(
            new Request(url, {
              method: "POST",
              headers: {
                host: "127.0.0.1",
                "x-forwarded-proto": "https",
                dpop: key.sign({
                  method: "POST",
                  url: "https://127.0.0.1/oauth/token",
                  token: "",
                  iat,
                }),
              },
              body: new URLSearchParams({
                grant_type: AuthTokenExchangeGrantType,
                subject_token: DEV_TOKEN,
                subject_token_type: AuthEnvironmentBootstrapTokenType,
                requested_token_type: AuthAccessTokenType,
              }),
            }),
            requestContext,
          );
          expect(proxied.status).toBe(200);

          const badProof = await environment.handler(
            tokenRequest(DEV_TOKEN, "not-a-proof"),
            requestContext,
          );
          expect(badProof.status).toBe(401);
          expect(badProof.headers.get("www-authenticate")).toBe("DPoP");
          const expired = await environment.handler(
            tokenRequest(DEV_TOKEN, key.sign({ method: "POST", url, token: "", iat: iat - 600 })),
            requestContext,
          );
          expect(expired.status).toBe(401);
          const expiredProxy = await environment.handler(
            new Request(url, {
              method: "POST",
              headers: {
                host: "127.0.0.1",
                "x-forwarded-proto": "https",
                dpop: key.sign({
                  method: "POST",
                  url: "https://127.0.0.1/oauth/token",
                  token: "",
                  iat: iat - 600,
                }),
              },
              body: new URLSearchParams({
                grant_type: AuthTokenExchangeGrantType,
                subject_token: DEV_TOKEN,
                subject_token_type: AuthEnvironmentBootstrapTokenType,
                requested_token_type: AuthAccessTokenType,
              }),
            }),
            requestContext,
          );
          expect(expiredProxy.status).toBe(401);
          expect(written).toEqual([]);
        }),
      (environment) => Effect.promise(() => environment.dispose()),
    );
  }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
);

const makeDesktopAuthServer = Effect.fn("makeDesktopAuthServer")(function* (
  baseDir: string,
  port: number,
) {
  const config = yield* ServerConfig.ServerConfig.pipe(
    Effect.provide(ServerConfig.layerTest(process.cwd(), baseDir)),
  );
  const routes = HttpApiBuilder.layer(AuthTestApi).pipe(
    Layer.provide(AuthHttp.layer),
    Layer.provide(AuthHttp.layerAuthenticatedAuth),
    Layer.provideMerge(
      EnvironmentAuth.layer.pipe(
        Layer.provide(SqlitePersistence.layerFromPath(config.dbPath)),
        Layer.provide(ServerSecretStore.layer),
        Layer.provide(ServerEnvironment.layerIdentity),
      ),
    ),
    Layer.provide(
      Layer.succeed(ServerConfig.ServerConfig, {
        ...config,
        mode: "desktop",
        host: "127.0.0.1",
        port,
        desktopBootstrapToken: "cookie-test-desktop-bootstrap",
      }),
    ),
    Layer.provideMerge(
      HttpPlatform.layer.pipe(
        Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
        Layer.provideMerge(Etag.layerWeak),
      ),
    ),
    Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
  );
  return yield* Effect.acquireRelease(
    Effect.sync(() => onMainListenerWeb(HttpRouter.toWebHandler(routes, { disableLogger: true }))),
    (server) => Effect.promise(() => server.dispose()),
  );
});

const makeCookieTestContext = Effect.fn("makeCookieTestContext")(function* () {
  const random = yield* SecureRandom.SecureRandom;
  return Context.make(SecureRandom.SecureRandom, random).pipe(
    Context.add(
      ServerSecretStore.ServerSecretStore,
      ServerSecretStore.ServerSecretStore.of({
        get: () => Effect.succeedNone,
        set: () => Effect.void,
        create: () => Effect.void,
        getOrCreateRandom: () => Effect.die("Not used by these routes."),
        remove: () => Effect.void,
      }),
    ),
  );
});

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))("desktop session cookies", (it) => {
  it.effect("keeps a persisted session authenticated after the backend port changes", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-cookie-port-" });
      const context = yield* makeCookieTestContext();
      const cookie = yield* Effect.gen(function* () {
        const before = yield* makeDesktopAuthServer(baseDir, 3773);
        return yield* Effect.promise(async () => {
          const response = await before.handler(
            postJson("/api/auth/browser-session", {
              credential: "cookie-test-desktop-bootstrap",
            }),
            context,
          );
          expect(response.status).toBe(200);
          return response.headers.getSetCookie()[0]!.split(";", 1)[0]!;
        });
      }).pipe(Effect.scoped);
      const after = yield* makeDesktopAuthServer(baseDir, 3774);
      yield* Effect.promise(async () => {
        const response = await after.handler(
          new Request("http://127.0.0.1:3774/api/auth/session", { headers: { cookie } }),
          context,
        );
        expect(response.status).toBe(200);
        const state = decodeAuthSession(await response.json());
        expect(state).toMatchObject({
          authenticated: true,
          sessionMethod: "browser-session-cookie",
        });
        expect(state.auth.sessionCookieName).toMatch(/^ntpo_session_[a-f0-9]{12}$/);
      });
    }).pipe(Effect.scoped),
  );

  it.effect("signs out other sessions and keeps the administrative session", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const context = yield* makeCookieTestContext();
      const server = yield* makeDesktopAuthServer(
        yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-cookie-revoked-" }),
        3774,
      );
      yield* Effect.promise(async () => {
        const bootstrap = await server.handler(
          postJson("/api/auth/browser-session", { credential: "cookie-test-desktop-bootstrap" }),
          context,
        );
        expect(bootstrap.status).toBe(200);
        const administrativeCookie = bootstrap.headers.getSetCookie()[0]!.split(";", 1)[0]!;
        const pairing = await server.handler(
          postJson("/api/auth/pairing-token", {}, { cookie: administrativeCookie }),
          context,
        );
        expect(pairing.status).toBe(200);
        const grant = decodePairingCredential(await pairing.json());
        const paired = await server.handler(
          postJson("/api/auth/browser-session", { credential: grant.credential }),
          context,
        );
        expect(paired.status).toBe(200);
        const pairedCookie = paired.headers.getSetCookie()[0]!.split(";", 1)[0]!;
        const probe = async (cookie: string) => {
          const response = await server.handler(
            new Request("http://127.0.0.1:3774/api/auth/session", { headers: { cookie } }),
            context,
          );
          return response.json();
        };
        expect(await probe(pairedCookie)).toMatchObject({ authenticated: true });
        const revoked = await server.handler(
          new Request("http://127.0.0.1:3774/api/auth/clients/revoke-others", {
            method: "POST",
            headers: { cookie: administrativeCookie },
          }),
          context,
        );
        expect(revoked.status).toBe(200);
        expect(await probe(pairedCookie)).toMatchObject({ authenticated: false });
        expect(await probe(administrativeCookie)).toMatchObject({ authenticated: true });
      });
    }).pipe(Effect.scoped),
  );

  it.effect("isolates two desktop environments", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const context = yield* makeCookieTestContext();
      const a = yield* makeDesktopAuthServer(
        yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-cookie-a-" }),
        3774,
      );
      const b = yield* makeDesktopAuthServer(
        yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-cookie-b-" }),
        3774,
      );
      yield* Effect.promise(async () => {
        const pair = async (server: typeof a) => {
          const response = await server.handler(
            postJson("/api/auth/browser-session", { credential: "cookie-test-desktop-bootstrap" }),
            context,
          );
          expect(response.status).toBe(200);
          return response.headers.getSetCookie()[0]!.split(";", 1)[0]!;
        };
        const cookieA = await pair(a);
        const cookieB = await pair(b);
        const nameA = cookieA.slice(0, cookieA.indexOf("="));
        const nameB = cookieB.slice(0, cookieB.indexOf("="));
        expect(nameA).not.toBe(nameB);
        const probe = async (server: typeof a, cookie: string) => {
          const response = await server.handler(
            new Request("http://127.0.0.1:3774/api/auth/session", { headers: { cookie } }),
            context,
          );
          return response.json();
        };
        for (const [own, foreign] of [
          [a, cookieB],
          [b, cookieA],
        ] as const) {
          expect(await probe(own, foreign)).toMatchObject({ authenticated: false });
          expect(await probe(own, `${cookieA}; ${cookieB}`)).toMatchObject({ authenticated: true });
        }
      });
    }).pipe(Effect.scoped),
  );
});
