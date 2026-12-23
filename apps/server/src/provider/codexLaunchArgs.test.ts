import * as NodeAssert from "node:assert/strict";

import { describe, it } from "vite-plus/test";

import {
  codexAppServerArgs,
  codexExecLaunchArgs,
  codexMcpListLaunchArgs,
  resolveCodexLaunchArgs,
} from "./codexLaunchArgs.ts";

describe("codexAppServerArgs", () => {
  it("preserves an escaped trailing space in the NTPO environment override", () => {
    const args = resolveCodexLaunchArgs("--strict-config", {
      NTPO_CODEX_LAUNCH_ARGS: "--cloud-skills-snapshot skills.json\\ ",
    });
    NodeAssert.deepStrictEqual(codexAppServerArgs(args), [
      "app-server",
      "--cloud-skills-snapshot",
      "skills.json ",
    ]);
    NodeAssert.equal(
      resolveCodexLaunchArgs("--strict-config", { NTPO_CODEX_LAUNCH_ARGS: " \t " }),
      "--strict-config",
    );
  });
  it("requests immediate unload while allowing an explicit override", () => {
    NodeAssert.deepStrictEqual(codexAppServerArgs("-c thread_unload_delay_secs=1800", true), [
      "app-server",
      "-c",
      "thread_unload_delay_secs=0",
      "-c",
      "thread_unload_delay_secs=1800",
    ]);
  });
  it("preserves escaped TOML quotes in config values", () => {
    NodeAssert.deepStrictEqual(
      codexAppServerArgs(String.raw`--config model=\"gpt-6.1-sol\" --strict-config`),
      ["app-server", "--config", 'model="gpt-6.1-sol"', "--strict-config"],
    );
  });
});

it("keeps local provider flags for exec and filters them from mcp list", () => {
  const input =
    "--strict-config --oss --local-provider ollama --profile local -p=work --listen off --enable foo";
  const exec = codexExecLaunchArgs(input);
  NodeAssert.deepStrictEqual(exec, [
    "--strict-config",
    "--oss",
    "--local-provider",
    "ollama",
    "--profile",
    "local",
    "-p=work",
    "--enable",
    "foo",
  ]);
  NodeAssert.deepStrictEqual(codexMcpListLaunchArgs(exec), [
    "--profile",
    "local",
    "-p=work",
    "--enable",
    "foo",
  ]);
});

describe("codexExecLaunchArgs", () => {
  it("filters apps, connectors and plugins from text generation and MCP listing", () => {
    const input = "--enable apps --enable=connectors --enable plugins --enable foo";
    NodeAssert.deepStrictEqual(codexExecLaunchArgs(input), ["--enable", "foo"]);
    NodeAssert.deepStrictEqual(codexMcpListLaunchArgs(codexExecLaunchArgs(input)), [
      "--enable",
      "foo",
    ]);
    NodeAssert.deepStrictEqual(
      codexMcpListLaunchArgs(["--enable", "apps", "--enable=plugins"]),
      [],
    );
  });
  it("keeps compact config and profile options", () => {
    NodeAssert.deepStrictEqual(codexExecLaunchArgs("-pwork -cmodel_provider=ollama"), [
      "-p=work",
      "-c=model_provider=ollama",
    ]);
  });
  it("drops hook enabling flags", () => {
    NodeAssert.deepStrictEqual(
      codexExecLaunchArgs(
        "--enable hooks --enable=hooks --enable codex_hooks --enable=codex_hooks --enable foo --disable hooks",
      ),
      ["--enable", "foo", "--disable", "hooks"],
    );
  });
  it("keeps shared codex flags and omits app-server-only flags", () => {
    NodeAssert.deepStrictEqual(
      codexExecLaunchArgs('--strict-config --enable foo --listen off --config model="gpt 5"'),
      ["--strict-config", "--enable", "foo", "--config", "model=gpt 5"],
    );
  });

  it("does not pair value-taking flags with adjacent flags", () => {
    NodeAssert.deepStrictEqual(codexExecLaunchArgs("--config --strict-config --enable --disable"), [
      "--strict-config",
    ]);
  });
});
