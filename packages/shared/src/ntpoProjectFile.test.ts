import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import {
  buildNtpoProjectFileJsonSchema,
  parseNtpoProjectFile,
  NtpoProjectFileFromJson,
} from "./ntpoProjectFile.ts";

const decodeJson = Schema.decodeUnknownSync(NtpoProjectFileFromJson);

describe("NtpoProjectFileFromJson", () => {
  it("decodes lenient JSONC with comments and trailing commas", () => {
    const decoded = decodeJson(`{
      // team scripts
      "iconPath": "assets/logo.svg",
      "scripts": [
        { "name": "Dev", "command": "pnpm dev", "stopOnSettle": true, },
      ],
    }`);

    expect(decoded.iconPath).toBe("assets/logo.svg");
    expect(decoded.scripts?.[0]).toEqual({ name: "Dev", command: "pnpm dev", stopOnSettle: true });
  });
});

describe("parseNtpoProjectFile", () => {
  it("reads project defaults from JSONC with a URL in a block comment", () => {
    expect(
      parseNtpoProjectFile(`{
        /* See https://exa.test/schema/t3.json */
        "defaultThreadEnvMode": "worktree"
      }`),
    ).toEqual({ defaultThreadEnvMode: "worktree" });
  });
});

it("publishes NTPO check-in script options", () => {
  const schema = buildNtpoProjectFileJsonSchema();
  expect(schema).toHaveProperty("properties.scripts.items.properties.checkInSharedCheckout");
  expect(schema).toHaveProperty("properties.scripts.items.properties.runAsCheck");
});
