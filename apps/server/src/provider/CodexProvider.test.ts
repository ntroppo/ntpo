import * as CodexErrors from "effect-codex-app-server/errors";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import {
  codexCustomEndpoint,
  codexEndpoint,
  codexRoutesSpendNativeQuota,
} from "./CodexProviderAccount.ts";
import { checkCodexProviderStatus } from "./CodexProvider.ts";
import { assert, it } from "@effect/vitest";
import { vi } from "vite-plus/test";
import { CodexSettings, ProviderDriverKind, ProviderInstanceId } from "@ntpo/contracts";
import * as Schema from "effect/Schema";
import { snapshotChecks } from "./ProviderDiagnosis.ts";
import { providerConstraints } from "../mcp/ProviderConstraints.ts";

import { applyPreferredCodexDefaultModel, mapCodexModelCapabilities } from "./CodexProvider.ts";

const decodeCodexSettings = Schema.decodeSync(CodexSettings);
const homeFixture = Effect.gen(function* () {
  const home = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped({
    prefix: "ntpo-codex-home-",
  });
  return { input: { settings: decodeCodexSettings({ homePath: home }), execution: { home } } };
});

it.effect("reports a deleted process cwd as a Codex working directory failure", () =>
  Effect.gen(function* () {
    const fixture = yield* homeFixture;
    using _cwd = vi.spyOn(process, "cwd").mockImplementation(() => {
      throw Object.assign(new Error("deleted"), { code: "ENOENT" });
    });
    const snapshot = yield* checkCodexProviderStatus(fixture.input.settings, undefined, {});
    assert.isTrue(snapshot.installed);
    assert.isUndefined(snapshot.cli);
    assert.equal(snapshot.status, "error");
    assert.include(snapshot.message ?? "", "working directory");
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { code: "EACCES", cwd: "/ntpo-test-missing-cwd-38401", installed: true },
  { code: "ENOENT", cwd: "/ntpo-test-missing-cwd-38401", installed: true },
  { code: "ENOENT", cwd: null, installed: false },
  { code: "EACCES", cwd: null, installed: true },
])("diagnoses Codex spawn $code for cwd $cwd", ({ code, cwd, installed }) =>
  Effect.gen(function* () {
    const fixture = yield* homeFixture;
    const spawnCwd = cwd ?? process.cwd();
    using _cwd = vi.spyOn(process, "cwd").mockReturnValue(spawnCwd);
    const snapshot = yield* checkCodexProviderStatus(
      { ...fixture.input.settings, binaryPath: "/ntpo-test-missing-codex" },
      () =>
        Effect.fail(
          new CodexErrors.CodexAppServerSpawnError({ command: "codex", cause: { code } }),
        ),
      {},
    );
    assert.equal(snapshot.installed, installed);
    // Only a command that was not found says the CLI is missing; a cwd or permission failure cannot tell.
    assert.equal(snapshot.cli, installed ? undefined : "missing");
    assert.equal(snapshot.status, "error");
    if (installed) {
      const checks = snapshotChecks({
        ...snapshot,
        instanceId: ProviderInstanceId.make("codex"),
        driver: ProviderDriverKind.make("codex"),
      });
      assert.isFalse(checks.some((check) => check.reason === "executable_missing"));
    }
    if (cwd) {
      assert.include(snapshot.message ?? "", cwd);
      assert.include(snapshot.message ?? "", "cannot enter");
      assert.notInclude(snapshot.message ?? "", "Binary path");
    } else if (code === "ENOENT") assert.include(snapshot.message ?? "", "Binary path");
    else assert.include(snapshot.message ?? "", "permission");
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("reports an unsearchable Codex spawn directory as a probe error", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const fixture = yield* homeFixture;
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-codex-cwd-" });
      yield* fs.chmod(directory, 0o000);
      yield* Effect.addFinalizer(() => fs.chmod(directory, 0o700).pipe(Effect.ignore));
      const cwd = process.getuid?.() === 0 ? `${directory}/missing` : directory;
      using _cwd = vi.spyOn(process, "cwd").mockReturnValue(cwd);
      const snapshot = yield* checkCodexProviderStatus(
        { ...fixture.input.settings, binaryPath: "/ntpo-test-missing-codex" },
        () =>
          Effect.fail(
            new CodexErrors.CodexAppServerSpawnError({
              command: "codex",
              cause: { code: "EACCES" },
            }),
          ),
        {},
      );
      assert.isTrue(snapshot.installed);
      assert.include(snapshot.message ?? "", cwd);
      assert.include(snapshot.message ?? "", "cannot enter");
      assert.notInclude(snapshot.message ?? "", "Binary path");
    }).pipe(Effect.provide(NodeServices.layer)),
  ),
);

it.effect("regression F2D-1: a Codex whose version probe cannot run is not reported missing", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const fixture = yield* homeFixture;
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-codex-interpreter-" });
      // The file exists; its interpreter does not, so running it fails as "not found".
      const binary = directory + "/codex";
      yield* fs.writeFileString(binary, "#!/ntpo-test-missing-interpreter\n");
      yield* fs.chmod(binary, 0o755);
      using _cwd = vi.spyOn(process, "cwd").mockReturnValue(directory);
      const snapshot = yield* checkCodexProviderStatus(
        { ...fixture.input.settings, binaryPath: binary },
        () =>
          Effect.fail(
            new CodexErrors.CodexAppServerSpawnError({
              command: "codex",
              cause: { code: "EPIPE" },
            }),
          ),
        {},
      );
      assert.notEqual(snapshot.cli, "missing");
      assert.isTrue(snapshot.installed);
    }).pipe(Effect.provide(NodeServices.layer)),
  ),
);

it("maps current Codex model capability fields", () => {
  const capabilities = mapCodexModelCapabilities({
    additionalSpeedTiers: [],
    defaultReasoningEffort: "super-high",
    description: "Test model",
    displayName: "GPT Test",
    hidden: false,
    id: "gpt-test",
    isDefault: true,
    model: "gpt-test",
    availableAccessPrograms: { cyber: ["standard", "daybreakBlue"] },
    defaultServiceTier: "flex",
    serviceTiers: [
      {
        id: "priority",
        name: "Fast",
        description: "Lower latency responses.",
      },
      {
        id: "flex",
        name: "Flex",
        description: "Lower-cost asynchronous routing.",
      },
    ],
    supportedReasoningEfforts: [
      {
        description: "Maximum reasoning",
        reasoningEffort: "super-high",
      },
    ],
  });

  assert.deepStrictEqual(capabilities.optionDescriptors, [
    {
      id: "reasoningEffort",
      label: "Reasoning",
      type: "select",
      options: [{ id: "super-high", label: "super-high", isDefault: true }],
      currentValue: "super-high",
    },
    {
      id: "serviceTier",
      label: "Service Tier",
      type: "select",
      options: [
        { id: "default", label: "Standard" },
        {
          id: "priority",
          label: "Fast",
          description: "Lower latency responses.",
        },
        {
          id: "flex",
          label: "Flex",
          description: "Lower-cost asynchronous routing.",
          isDefault: true,
        },
      ],
      currentValue: "flex",
    },
    {
      id: "cyberAccessProgram",
      label: "Cyber Access",
      type: "select",
      options: [
        { id: "standard", label: "Standard", isDefault: true },
        { id: "daybreakBlue", label: "Daybreak Blue" },
      ],
      currentValue: "standard",
    },
  ]);
});

it("uses standard routing when the catalog has no default service tier", () => {
  const capabilities = mapCodexModelCapabilities({
    additionalSpeedTiers: ["fast"],
    defaultReasoningEffort: "medium",
    defaultServiceTier: null,
    description: "Test model",
    displayName: "GPT Test",
    hidden: false,
    id: "gpt-test",
    isDefault: true,
    model: "gpt-test",
    serviceTiers: [
      {
        id: "priority",
        name: "Fast",
        description: "1.5x speed, increased usage",
      },
      {
        id: "ultrafast",
        name: "Ultrafast",
        description: "The fastest available responses for latency-sensitive work.",
      },
    ],
    supportedReasoningEfforts: [],
  });

  assert.deepStrictEqual(capabilities.optionDescriptors, [
    {
      id: "serviceTier",
      label: "Service Tier",
      type: "select",
      options: [
        { id: "default", label: "Standard", isDefault: true },
        {
          id: "priority",
          label: "Fast",
          description: "1.5x speed, increased usage",
        },
        {
          id: "ultrafast",
          label: "Ultrafast",
          description: "Even faster, more expensive",
        },
      ],
      currentValue: "default",
    },
  ]);
});

it("marks the most preferred available model as default", () => {
  const models = applyPreferredCodexDefaultModel([
    { slug: "gpt-5.6-terra", name: "GPT-5.6-Terra", isCustom: false, capabilities: null },
    { slug: "gpt-5.4", name: "GPT-5.4", isCustom: false, isDefault: true, capabilities: null },
  ]);

  assert.deepStrictEqual(
    models.map((model) => ({ slug: model.slug, isDefault: model.isDefault })),
    [
      { slug: "gpt-5.6-terra", isDefault: true },
      { slug: "gpt-5.4", isDefault: undefined },
    ],
  );
});

it("ranks qualified Codex models while preserving their wire ids", () => {
  const models = applyPreferredCodexDefaultModel([
    {
      slug: "openai.gpt-5.6-luna",
      name: "Luna",
      isCustom: false,
      isDefault: true,
      capabilities: null,
    },
    { slug: "openai.gpt-5.6-sol", name: "Sol", isCustom: false, capabilities: null },
  ]);
  assert.deepStrictEqual(
    models.filter((model) => model.isDefault).map((model) => model.slug),
    ["openai.gpt-5.6-sol"],
  );
});

it("ignores custom models that shadow a preferred slug", () => {
  const models = applyPreferredCodexDefaultModel([
    { slug: "gpt-5.6-sol", name: "gpt-5.6-sol", isCustom: true, capabilities: null },
    { slug: "gpt-5.4", name: "GPT-5.4", isCustom: false, isDefault: true, capabilities: null },
  ]);

  assert.deepStrictEqual(models.find((model) => model.isDefault)?.slug, "gpt-5.4");
});

const ROUTED_CODEX = String.raw`#!/usr/bin/env node
const fs = require("node:fs");
const readline = require("node:readline");
const overrides = {};
for (const arg of process.argv.slice(2)) {
  const match = /^(model_provider|openai_base_url|model_catalog_json)=(.*)$/.exec(arg);
  if (match) overrides[match[1]] = JSON.parse(match[2]);
}
const write = (message) => process.stdout.write(JSON.stringify(message) + "\n");
readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  let result;
  if (method === "initialize") result = { userAgent: "codex/0.162.0", codexHome: process.env.CODEX_HOME, platformFamily: "unix", platformOs: "macos" };
  else if (method === "config/read") result = { config: overrides, origins: {} };
  else if (method === "account/read") { fs.appendFileSync(process.env.CODEX_HOME + "/account-observed", JSON.stringify(overrides)); result = { account: null, requiresOpenaiAuth: false }; }
  else if (method === "skills/list") result = { data: [] };
  else if (method === "model/list") result = { data: [], nextCursor: null };
  else { write({ id, error: { code: -32601, message: "unsupported" } }); return; }
  write({ id, result });
});`;

const ROUTED_MODEL = {
  additionalSpeedTiers: [],
  defaultReasoningEffort: "medium",
  description: "Routed model",
  displayName: "Claude Opus",
  hidden: false,
  id: "anthropic/claude-opus-5-5",
  isDefault: true,
  model: "anthropic/claude-opus-5-5",
  serviceTiers: [],
  supportedReasoningEfforts: [{ description: "Balanced", reasoningEffort: "medium" }],
};
it.effect.each([
  { name: "local proxy", endpoint: "http://127.0.0.1:10100/v1", usable: true },
  { name: "omitted openai_base_url (OpenAI default)", endpoint: undefined, usable: false },
  { name: "explicit OpenAI", endpoint: "https://api.openai.com/v1", usable: false },
  { name: "trailing-dot OpenAI host", endpoint: "https://api.openai.com./v1", usable: false },
  {
    name: "unverified endpoint (OPENAI_BASE_URL disagrees with config)",
    endpoint: "http://127.0.0.1:10100/v1",
    environment: { OPENAI_BASE_URL: "http://127.0.0.1:9999/v1" },
    usable: false,
  },
])(
  "a logged-out Codex lists models and accepts child tasks only when its endpoint is not OpenAI's: $name",
  ({ endpoint, environment, usable }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const fixture = yield* homeFixture;
      const config = endpoint === undefined ? {} : { openai_base_url: endpoint };
      const peer = ROUTED_CODEX.replace(
        "const write = (message)",
        `Object.assign(overrides, ${JSON.stringify(config)});\nconst write = (message)`,
      )
        .replace(
          "result = { account: null, requiresOpenaiAuth: false }",
          "result = { account: null, requiresOpenaiAuth: true }",
        )
        .replace(
          "result = { data: [], nextCursor: null }",
          `result = { data: [${JSON.stringify(ROUTED_MODEL)}], nextCursor: null }`,
        );
      const binary = `${fixture.input.execution.home}/logged-out-codex`;
      yield* fs.writeFileString(binary, peer);
      yield* fs.chmod(binary, 0o755);
      const snapshot = yield* checkCodexProviderStatus(
        { ...fixture.input.settings, binaryPath: binary },
        undefined,
        environment ?? {},
      );
      const constraints = providerConstraints(
        {
          ...snapshot,
          instanceId: ProviderInstanceId.make("codex"),
          driver: ProviderDriverKind.make("codex"),
        },
        true,
      );
      if (usable) {
        assert.equal(snapshot.status, "ready");
        assert.equal(snapshot.auth.status, "unknown");
        assert.include(
          snapshot.models.map((model) => model.slug),
          ROUTED_MODEL.model,
        );
        assert.deepStrictEqual(constraints, []);
        return;
      }
      assert.equal(snapshot.status, "error");
      assert.equal(snapshot.auth.status, "unauthenticated");
      assert.deepStrictEqual(snapshot.models, []);
      assert.include(constraints, snapshot.message);
      assert.include(snapshot.message ?? "", fixture.input.settings.homePath);
      assert.isTrue(constraints.some((constraint) => constraint.includes("Run `codex login`")));
      assert.notInclude(
        constraints,
        "Codex CLI is not authenticated. Run `codex login` and try again.",
      );
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("a failed routing read permits a later quota probe without guessing the account", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const fixture = yield* homeFixture;
    const binary = fixture.input.execution.home + "/quota-codex";
    yield* fs.writeFileString(
      fixture.input.execution.home + "/models_cache.json",
      JSON.stringify({ fetched_at: "2099-01-01T00:00:00Z" }),
    );
    const peer = ROUTED_CODEX.replace(
      "result = { account: null, requiresOpenaiAuth: false }",
      'result = { account: { type: "chatgpt", email: "test@example.com", planType: "pro" }, requiresOpenaiAuth: true }',
    ).replace(
      'else if (method === "config/read")',
      'else if (method === "account/rateLimits/read") { fs.writeFileSync(process.env.CODEX_HOME + "/observed-usage", "yes"); result = { rateLimits: { limitId: "codex", primary: { usedPercent: 27, resetsAt: 2000100000, windowDurationMins: 300 } } }; } else if (method === "config/read" && !process.env.FAIL_ROUTE)',
    );
    yield* fs.writeFileString(binary, peer);
    yield* fs.chmod(binary, 0o755);
    const settings = { ...fixture.input.settings, binaryPath: binary };
    const failed = yield* checkCodexProviderStatus(settings, undefined, { FAIL_ROUTE: "1" });
    assert.equal(failed.auth.status, "authenticated");
    assert.equal(failed.usageLimits?.unavailable?.reason, "probeFailed");
    assert.isFalse(yield* fs.exists(settings.homePath + "/observed-usage"));
    const retried = yield* checkCodexProviderStatus(settings, undefined, {});
    assert.equal(retried.usageLimits?.windows[0]?.usedPercent, 27);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it("reports native quota only for an OpenAI login on a native route", () => {
  const chatgpt = { type: "chatgpt", email: "a@example.com", planType: "pro" } as const;
  const hub = {
    model_provider: "hub",
    model_providers: { hub: { base_url: "https://hub.example.com/v1" } },
  };
  const cases = [
    ["default route", chatgpt, true, {}, true],
    ["openai base url", chatgpt, true, { openai_base_url: "https://chatgpt.com/x" }, true],
    ["openai proxy url", chatgpt, true, { openai_base_url: "https://proxy.example.com" }, false],
    ["custom provider", chatgpt, true, hub, false],
    ["unknown provider id", chatgpt, true, { model_provider: "missing" }, false],
    ["unreadable config", chatgpt, true, null, false],
    ["login not required", chatgpt, false, {}, false],
    ["api key", { type: "apiKey" }, true, {}, false],
  ] as const;
  for (const [name, account, requiresOpenaiAuth, config, expected] of cases) {
    assert.strictEqual(
      codexRoutesSpendNativeQuota({ account, requiresOpenaiAuth }, config),
      expected,
      name,
    );
  }
  // The custom endpoint is what a usage-limit hub is matched against.
  assert.strictEqual(codexCustomEndpoint(hub), "https://hub.example.com");
  assert.strictEqual(
    codexCustomEndpoint({ openai_base_url: "http://127.0.0.1:8317/v1" }),
    "http://127.0.0.1:8317",
  );
  assert.strictEqual(codexCustomEndpoint({ openai_base_url: "https://chatgpt.com/x" }), undefined);
  assert.strictEqual(codexCustomEndpoint({}), undefined);
});

it("takes the Codex endpoint from the config, else from the launch environment", () => {
  const hub = {
    model_provider: "hub",
    model_providers: { hub: { base_url: "https://hub.example.com/v1" } },
  };
  assert.strictEqual(codexEndpoint({}, "http://127.0.0.1:4318/v1"), "http://127.0.0.1:4318");
  assert.strictEqual(codexEndpoint(hub, "http://127.0.0.1:4318/v1"), "https://hub.example.com");
  assert.strictEqual(codexEndpoint({}, "https://chatgpt.com/backend-api/codex"), undefined);
});
