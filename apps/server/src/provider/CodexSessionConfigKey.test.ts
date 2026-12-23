import { CodexSettings } from "@ntpo/contracts";
import { assert, it } from "@effect/vitest";
import * as Schema from "effect/Schema";

import { codexSessionConfigKey } from "./CodexSessionConfigKey.ts";

const settings = Schema.decodeSync(CodexSettings)({});
const environment = { PATH: "/usr/bin", HOME: "/home/ntpo" };
const key = codexSessionConfigKey(settings, environment);

it("settings that reach the Codex process restart it; custom models do not", () => {
  for (const changed of [
    { ...settings, binaryPath: "/opt/codex/bin/codex" },
    { ...settings, homePath: "/tmp/codex-home" },
    { ...settings, enabled: false },
    { ...settings, launchArgs: "--profile work" },
  ] satisfies ReadonlyArray<CodexSettings>)
    assert.notStrictEqual(codexSessionConfigKey(changed, environment), key);
  assert.notStrictEqual(
    codexSessionConfigKey(settings, { ...environment, OPENAI_API_KEY: "sk-new" }),
    key,
  );
  assert.strictEqual(
    codexSessionConfigKey(
      { ...settings, customModels: [{ slug: "gpt-x", name: "GPT X" }] } as CodexSettings,
      { HOME: "/home/ntpo", PATH: "/usr/bin" },
    ),
    key,
  );
});
