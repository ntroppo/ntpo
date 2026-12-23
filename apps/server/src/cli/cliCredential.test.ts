// @effect-diagnostics nodeBuiltinImport:off - CLI integration reads the temp state directory.
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, expect, it, vi } from "@effect/vitest";
import * as NetService from "@ntpo/shared/Net";
import { CliError, Command } from "effect/cli";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import * as TestConsole from "effect/testing/TestConsole";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { cli } from "../binCli.ts";
import { signOut } from "./login.ts";
import {
  makePersistedServerRuntimeState,
  persistServerRuntimeState,
} from "../serverRuntimeState.ts";
import {
  type CliLogin,
  type StoredLogin,
  resolveCliCredential,
  threadEnvironmentFrom,
} from "./cliCredential.ts";

const ENDPOINT = "http://127.0.0.1:47011/mcp";
const AUTHORIZATION = "Bearer thread-token";

const everyThreadCredentialShape = [
  {
    label: "both empty",
    env: { NTPO_ACP_MCP_ENDPOINT: "", NTPO_ACP_MCP_AUTHORIZATION: "" },
  },
  { label: "endpoint only", env: { NTPO_ACP_MCP_ENDPOINT: ENDPOINT } },
  { label: "authorization only", env: { NTPO_ACP_MCP_AUTHORIZATION: AUTHORIZATION } },
  {
    label: "empty authorization",
    env: { NTPO_ACP_MCP_ENDPOINT: ENDPOINT, NTPO_ACP_MCP_AUTHORIZATION: "" },
  },
  {
    label: "valid credential",
    env: { NTPO_ACP_MCP_ENDPOINT: ENDPOINT, NTPO_ACP_MCP_AUTHORIZATION: AUTHORIZATION },
  },
] as const;

const validShell = everyThreadCredentialShape.find((shell) => shell.label === "valid credential")!;

const mintingCommands = [
  ["auth", "pairing", "create"],
  ["auth", "session", "issue"],
  ["auth", "client", "create", "--name", "agent"],
  ["pair"],
  ["login"],
  ["project", "add", "."],
  ["project", "remove", "."],
  ["project", "rename", ".", "x"],
] as const;

const tempBaseDirRemovedOnScopeClose = Effect.acquireRelease(
  Effect.sync(() => NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "ntpo-cli-credential-"))),
  (directory) => Effect.sync(() => NodeFS.rmSync(directory, { recursive: true, force: true })),
);

const THREAD_VARIABLES = ["NTPO_ACP_MCP_ENDPOINT", "NTPO_ACP_MCP_AUTHORIZATION"] as const;

const runCli = (args: ReadonlyArray<string>, env: Record<string, string> = {}) =>
  Effect.acquireUseRelease(
    Effect.sync(() => {
      for (const name of THREAD_VARIABLES) vi.stubEnv(name, env[name]);
    }),
    () => runCliUnstubbed(args, env),
    () => Effect.sync(() => vi.unstubAllEnvs()),
  );

const runCliUnstubbed = (args: ReadonlyArray<string>, env: Record<string, string>) =>
  Command.runWith(cli, { version: "0.0.0" })(args).pipe(
    Effect.provide(
      Layer.mergeAll(
        NodeServices.layer,
        NodeCrypto.layer,
        NetService.layer,
        TestConsole.layer,
        ConfigProvider.layer(ConfigProvider.fromEnv({ env })),
      ),
    ),
  );

describe("credential-minting commands", () => {
  it.effect(
    "issues a member session and refuses a runtime-mode ceiling a member session does not carry",
    () =>
      Effect.gen(function* () {
        const baseDir = yield* tempBaseDirRemovedOnScopeClose;
        const node = "a".repeat(26);
        yield* runCli([
          "auth",
          "session",
          "issue",
          "--base-dir",
          baseDir,
          "--pen-member",
          node,
          "--json",
        ]);
        const lines = yield* TestConsole.logLines;
        expect(lines.join("\n")).toContain(`pen-member:${node}`);
        const result = yield* runCli([
          "auth",
          "session",
          "issue",
          "--base-dir",
          baseDir,
          "--pen-member",
          node,
          "--subject",
          "browser",
        ]).pipe(Effect.result);
        expect(result._tag).toBe("Failure");
        const malformed = yield* runCli([
          "auth",
          "session",
          "issue",
          "--base-dir",
          baseDir,
          "--pen-member",
          "invalid",
        ]).pipe(Effect.result);
        expect(malformed._tag).toBe("Failure");
        const ceiling = yield* runCli([
          "auth",
          "session",
          "issue",
          "--base-dir",
          baseDir,
          "--pen-member",
          node,
          "--runtime-mode-ceiling",
          "approval-required",
        ]).pipe(Effect.result);
        expect(ceiling._tag).toBe("Failure");
      }).pipe(Effect.scoped, Effect.provide(TestConsole.layer)),
  );
  it.effect.each(
    mintingCommands.flatMap((command) =>
      everyThreadCredentialShape.map((shell) => ({
        command,
        shell,
        label: `${command.join(" ")}, ${shell.label}`,
      })),
    ),
  )("refuse inside a thread before opening state: $label", ({ command, shell }) =>
    Effect.gen(function* () {
      const baseDir = yield* tempBaseDirRemovedOnScopeClose;
      const error = yield* runCli([...command, "--base-dir", baseDir], shell.env).pipe(Effect.flip);
      assert.instanceOf(error, CliError.UserError);
      expect(error.userMessage).toContain("holds an ntpo thread credential");
      expect(NodeFS.readdirSync(baseDir)).toEqual([]);
    }).pipe(Effect.scoped),
  );
});

class RevokeFailed extends Schema.TaggedError<RevokeFailed>()("RevokeFailed", {
  detail: Schema.String,
}) {}

const login = (expiresAt: string): CliLogin => ({
  version: 1,
  sessionId: "session-1",
  token: "login-token",
  label: "ntpo CLI",
  expiresAt,
});
const stored = (value: CliLogin): StoredLogin => ({
  endpoint: "http://127.0.0.1:3773/mcp",
  login: value,
});
const mustNotReadLogin = Effect.die("the stored login must not be read");

describe("resolveCliCredential", () => {
  it.effect("uses the thread's own credential without reading a stored login", () =>
    Effect.gen(function* () {
      const credential = yield* resolveCliCredential(
        threadEnvironmentFrom(validShell.env),
        mustNotReadLogin,
      );
      assert.deepStrictEqual(credential, {
        source: "thread",
        endpoint: ENDPOINT,
        authorization: AUTHORIZATION,
      });
    }),
  );

  it.effect.each([
    ...everyThreadCredentialShape.filter((shell) => shell !== validShell),
    {
      label: "endpoint not a URL",
      env: { NTPO_ACP_MCP_ENDPOINT: "ntpo", NTPO_ACP_MCP_AUTHORIZATION: AUTHORIZATION },
    },
  ])("fails closed on an unusable thread credential ($label)", ({ env }) =>
    Effect.gen(function* () {
      const error = yield* resolveCliCredential(threadEnvironmentFrom(env), mustNotReadLogin).pipe(
        Effect.flip,
      );
      expect(error.reason).toBe("thread_credential_invalid");
    }),
  );

  it.effect("outside a thread uses the stored login until it expires", () =>
    Effect.gen(function* () {
      const absent = threadEnvironmentFrom({});
      const missing = yield* resolveCliCredential(absent, Effect.succeedNone).pipe(Effect.flip);
      expect(missing.reason).toBe("not_logged_in");

      const day = login("1970-01-02T00:00:00.000Z");
      const credential = yield* resolveCliCredential(absent, Effect.succeedSome(stored(day)));
      expect(credential).toMatchObject({ source: "login", authorization: "Bearer login-token" });

      yield* TestClock.adjust("2 days");
      const expired = yield* resolveCliCredential(absent, Effect.succeedSome(stored(day))).pipe(
        Effect.flip,
      );
      expect(expired.reason).toBe("login_expired");
      expect(expired.detail).toBe("Your ntpo login has expired. Run ntpo login again.");
    }),
  );
});

describe("ntpo thread", () => {
  it.effect(
    "inside a thread calls only the thread's endpoint, stops when it is refused, and mints nothing",
    () =>
      Effect.gen(function* () {
        const baseDir = yield* tempBaseDirRemovedOnScopeClose;
        using fetch = vi
          .spyOn(globalThis, "fetch")
          .mockImplementation(async () => new Response(null, { status: 401 }));
        const error = yield* runCli(
          ["thread", "list", "--base-dir", baseDir, "--project", "proj-1"],
          validShell.env,
        ).pipe(Effect.flip);
        expect(String(error)).toContain("401");
        expect(fetch).toHaveBeenCalledTimes(1);
        const [url, init] = fetch.mock.calls[0] ?? [];
        expect(String(url)).toBe(ENDPOINT);
        expect(new Headers(init?.headers).get("authorization")).toBe(AUTHORIZATION);
        expect(NodeFS.readdirSync(baseDir)).toEqual([]);
      }).pipe(Effect.scoped),
  );

  it.effect("outside a thread without a login asks for ntpo login instead of minting", () =>
    Effect.gen(function* () {
      const baseDir = yield* tempBaseDirRemovedOnScopeClose;
      const error = yield* runCli([
        "thread",
        "list",
        "--base-dir",
        baseDir,
        "--project",
        "proj-1",
      ]).pipe(Effect.flip);
      expect(error).toMatchObject({ _tag: "CliCredentialError", reason: "not_logged_in" });
    }).pipe(Effect.scoped),
  );

  it.effect("asks for a newer ntpo CLI when the server's answer does not match", () =>
    Effect.gen(function* () {
      const baseDir = yield* tempBaseDirRemovedOnScopeClose;
      using _fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
        const body =
          typeof init?.body === "string"
            ? (JSON.parse(init.body) as { readonly method?: string; readonly id?: unknown })
            : undefined;
        if (init?.method === "DELETE") return new Response(null, { status: 200 });
        if (body?.method === "initialize")
          return Response.json(
            {
              jsonrpc: "2.0",
              id: body.id,
              result: {
                protocolVersion: "2025-06-18",
                capabilities: {},
                serverInfo: { name: "t", version: "1" },
              },
            },
            { headers: { "mcp-session-id": "session-1" } },
          );
        if (body?.method === "notifications/initialized")
          return new Response(null, { status: 202 });
        return Response.json({
          jsonrpc: "2.0",
          id: body?.id,
          result: { content: [], structuredContent: { unexpected: true } },
        });
      });
      const error = yield* runCli(
        ["thread", "list", "--base-dir", baseDir, "--project", "proj-1"],
        validShell.env,
      ).pipe(Effect.flip);
      expect(error).toMatchObject({
        _tag: "ThreadToolFailedError",
        detail: expect.stringMatching(
          /^The server sent an unexpected \S+ result\. Update the ntpo CLI to match the server\.$/,
        ),
      });
    }).pipe(Effect.scoped),
  );
});

it.effect("stored login never sends its token to a dead server's former port", () =>
  Effect.gen(function* () {
    const baseDir = yield* tempBaseDirRemovedOnScopeClose;
    const stateDir = NodePath.join(baseDir, "userdata");
    NodeFS.mkdirSync(stateDir, { recursive: true });
    NodeFS.writeFileSync(
      NodePath.join(stateDir, "cli-login.json"),
      JSON.stringify(login("2030-01-01T00:00:00.000Z")),
    );
    const state = yield* makePersistedServerRuntimeState({
      config: { host: "127.0.0.1", devUrl: undefined },
      port: 3773,
    });
    yield* persistServerRuntimeState({
      path: NodePath.join(stateDir, "server-runtime.json"),
      state: { ...state, pid: 4_194_305 },
    });
    using fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response(null, { status: 401 }));
    const error = yield* runCli([
      "thread",
      "list",
      "--base-dir",
      baseDir,
      "--project",
      "proj-1",
    ]).pipe(Effect.flip);
    expect(error).toMatchObject({ reason: "server_not_running" });
    expect(fetch).not.toHaveBeenCalled();
  }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
);

describe("ntpo login", () => {
  it.effect(
    "the session listing reports connection state as unknown, since only the running server knows it",
    () =>
      Effect.gen(function* () {
        const baseDir = yield* tempBaseDirRemovedOnScopeClose;
        yield* runCli(["auth", "session", "issue", "--base-dir", baseDir, "--json"]);
        yield* runCli(["auth", "session", "list", "--base-dir", baseDir, "--json"]);
        const listed = JSON.parse(String((yield* TestConsole.logLines).at(-1))) as ReadonlyArray<{
          readonly connected: unknown;
        }>;
        expect(listed.map((session) => session.connected)).toEqual([null]);

        yield* runCli(["auth", "session", "list", "--base-dir", baseDir]);
        expect((yield* TestConsole.logLines).map(String).join("\n")).toContain(
          "Connection state is known only to the running server; see Settings → Connections.",
        );
      }).pipe(Effect.scoped),
  );
  it.effect(
    "stores one private mcp-client session, replaces it on relogin, and revokes it on logout",
    () =>
      Effect.gen(function* () {
        const baseDir = yield* tempBaseDirRemovedOnScopeClose;
        const clients = () =>
          runCli(["auth", "client", "list", "--base-dir", baseDir, "--json"]).pipe(
            Effect.andThen(TestConsole.logLines),
            Effect.map((lines) =>
              (
                JSON.parse(String(lines.at(-1))) as ReadonlyArray<{ readonly sessionId: string }>
              ).map((session) => session.sessionId),
            ),
          );
        const loginFile = () => NodePath.join(baseDir, "userdata", "cli-login.json");
        const storedSession = () =>
          (JSON.parse(NodeFS.readFileSync(loginFile(), "utf8")) as CliLogin).sessionId;

        yield* runCli(["login", "--base-dir", baseDir]);
        const first = storedSession();
        expect(NodeFS.statSync(loginFile()).mode & 0o777).toBe(0o600);
        expect(yield* clients()).toEqual([first]);

        yield* runCli(["login", "--base-dir", baseDir]);
        const second = storedSession();
        expect(second).not.toBe(first);
        expect(yield* clients()).toEqual([second]);

        yield* runCli(["logout", "--base-dir", baseDir]);
        expect(NodeFS.existsSync(loginFile())).toBe(false);
        expect(yield* clients()).toEqual([]);
      }).pipe(Effect.scoped),
  );
  it.effect("calls an unreadable stored login not an ntpo login and asks for ntpo login", () =>
    Effect.gen(function* () {
      const baseDir = yield* tempBaseDirRemovedOnScopeClose;
      const file = NodePath.join(baseDir, "userdata", "cli-login.json");
      NodeFS.mkdirSync(NodePath.dirname(file), { recursive: true });
      NodeFS.writeFileSync(file, "not a login");
      const error = yield* runCli([
        "thread",
        "list",
        "--base-dir",
        baseDir,
        "--project",
        "proj-1",
      ]).pipe(Effect.flip);
      expect(error).toMatchObject({
        _tag: "CliCredentialError",
        reason: "login_unreadable",
        detail: `${file} is not an ntpo login. Run ntpo login again.`,
      });
    }).pipe(Effect.scoped),
  );
  it.effect("describes logout as revoking this terminal's ntpo login", () =>
    Effect.gen(function* () {
      yield* runCli(["logout", "--help"]);
      expect((yield* TestConsole.logLines).map(String).join("\n")).toContain(
        "Revoke this terminal's ntpo login and forget it.",
      );
    }),
  );
  it.effect(
    "shows an expired stored login as an expired ntpo login, not as a credential, once the CLI clock advances past expiresAt",
    () =>
      Effect.gen(function* () {
        const baseDir = yield* tempBaseDirRemovedOnScopeClose;
        const stateDir = NodePath.join(baseDir, "userdata");
        NodeFS.mkdirSync(stateDir, { recursive: true });
        const file = NodePath.join(stateDir, "cli-login.json");
        NodeFS.writeFileSync(file, JSON.stringify(login("1970-01-02T00:00:00.000Z")));
        const state = yield* makePersistedServerRuntimeState({
          config: { host: "127.0.0.1", devUrl: undefined },
          port: 3773,
        });
        yield* persistServerRuntimeState({
          path: NodePath.join(stateDir, "server-runtime.json"),
          state: { ...state, pid: process.pid },
        });
        using _fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
          throw new Error("an expired login must not reach the server");
        });
        yield* TestClock.adjust("2 days");
        const error = yield* runCli(["whoami", "--base-dir", baseDir]).pipe(Effect.flip);
        assert.instanceOf(error, CliError.UserError);
        expect(error.userMessage).toBe("Your ntpo login has expired. Run ntpo login again.");
        expect(_fetch).not.toHaveBeenCalled();
        expect(NodeFS.existsSync(file)).toBe(true);
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, NetService.layer, TestClock.layer()),
        ),
      ),
  );
  it.effect("keeps the login when revocation fails, so a valid session is never forgotten", () =>
    Effect.gen(function* () {
      const stateDir = yield* tempBaseDirRemovedOnScopeClose;
      const file = NodePath.join(stateDir, "cli-login.json");
      NodeFS.writeFileSync(file, JSON.stringify(login("2030-01-01T00:00:00.000Z")));
      const paths = {
        stateDir,
        serverRuntimeStatePath: NodePath.join(stateDir, "server-runtime.json"),
      };

      const failed = yield* signOut(
        () => Effect.fail(new RevokeFailed({ detail: "database is locked" })),
        paths,
      ).pipe(Effect.flip);
      assert.instanceOf(failed, CliError.UserError);
      expect(failed.userMessage).toContain("still valid");
      expect(NodeFS.existsSync(file)).toBe(true);

      expect(yield* signOut(() => Effect.succeed(true), paths)).toBe("signed_out");
      expect(NodeFS.existsSync(file)).toBe(false);
      expect(yield* signOut(() => Effect.succeed(true), paths)).toBe("not_signed_in");
    }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
  );
});
