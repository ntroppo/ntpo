import { describe, expect, it } from "vite-plus/test";

import { removeAmbientProviderEnv } from "./providerEnv.ts";

describe("removeAmbientProviderEnv", () => {
  it("drops the variables an NTPO thread injects and keeps CI and opt-in test knobs (#1092)", () => {
    const env: NodeJS.ProcessEnv = {
      PATH: "/usr/bin",
      NTPO_ACP_MCP_ENDPOINT: "http://127.0.0.1:3773/mcp",
      NTPO_ACP_MCP_AUTHORIZATION: "Bearer thread-token",
      NTPO_CLI_PATH: "/home/user/.ntpo/desktop/bin/ntpo",
      NTPO_HOME: "/home/user/.ntpo/desktop",
      ANTHROPIC_AUTH_TOKEN: "secret",
      NTPO_TEST_TMP_GUARD: "fail",
      NTPO_TEST_PARENT_TMPDIR: "/tmp/ntpo-ci",
      NTPO_TEST_HEADLESS_SHELL: "/opt/chrome-headless-shell",
      NTPO_MEMORY_GROWTH: "1",
      NTPO_TRANSFER_BUDGET_REPORT_PATH: "/tmp/report.md",
    };
    removeAmbientProviderEnv(env);
    expect(env).toEqual({
      PATH: "/usr/bin",
      NTPO_TEST_TMP_GUARD: "fail",
      NTPO_TEST_PARENT_TMPDIR: "/tmp/ntpo-ci",
      NTPO_TEST_HEADLESS_SHELL: "/opt/chrome-headless-shell",
      NTPO_MEMORY_GROWTH: "1",
      NTPO_TRANSFER_BUDGET_REPORT_PATH: "/tmp/report.md",
    });
  });

  it("keeps everything when a live run opts out", () => {
    const env: NodeJS.ProcessEnv = {
      NTPO_TEST_KEEP_PROVIDER_ENV: "1",
      NTPO_ACP_MCP_AUTHORIZATION: "Bearer thread-token",
      ANTHROPIC_AUTH_TOKEN: "secret",
    };
    removeAmbientProviderEnv(env);
    expect(env).toEqual({
      NTPO_TEST_KEEP_PROVIDER_ENV: "1",
      NTPO_ACP_MCP_AUTHORIZATION: "Bearer thread-token",
      ANTHROPIC_AUTH_TOKEN: "secret",
    });
  });
});
