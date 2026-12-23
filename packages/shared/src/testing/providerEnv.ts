// Agent shells carry real provider credentials (CLIProxy sets ANTHROPIC_AUTH_TOKEN and
// ANTHROPIC_BASE_URL) and the agent's own ntpo state: a ntpo thread's MCP credential, CLI
// launcher, and home. Tests that read the ambient environment then pass or fail by who runs
// them. Tests that need one of these variables set it themselves. Set
// NTPO_TEST_KEEP_PROVIDER_ENV=1 to keep them, for example for a live run.
const PROVIDER_ENV_PREFIXES = [
  "ANTHROPIC_",
  "CLAUDE_",
  "CODEX_",
  "OPENAI_",
  "NTPO_",
  "NTPO_CLI_PATH",
  "NTPO_DESKTOP_CLI_LAUNCHER",
  "NTPO_SERVICE_LAUNCHER_CONTEXT",
  "NTPO_BOOT_SERVICE_UNIT",
  "NTPO_RELEASE_BASE_URL",
  "NTPO_INSTALL_BIN_DIR",
];

// Test harness knobs: the temp sandbox guard, opt-in fixtures, and the keep flag itself.
const KEPT_ENV_PREFIXES = ["NTPO_TEST_"];

const KEPT_ENV = new Set([
  // Set by hand to write the transfer budget report, result and scenarios
  // (docs/internals/performance-regressions.md).
  "NTPO_TRANSFER_BUDGET_REPORT_PATH",
  "NTPO_TRANSFER_BUDGET_RESULT_PATH",
  "NTPO_TRANSFER_BUDGET_SCENARIOS_PATH",
  // CI's memory growth task, and the baseline run of the same suite.
  "NTPO_MEMORY_GROWTH",
  "NTPO_RECEIVE_BASELINE",
  // Opt-in: the shell the SSH runner tests use, and the live second-machine check.
  "NTPO_SSH_TEST_SHELL",
  "NTPO_REMOTE_LIVE_HOST",
  "NTPO_REMOTE_LIVE_PROJECT_ID",
]);

export const removeAmbientProviderEnv = (env: NodeJS.ProcessEnv): void => {
  if (env.NTPO_TEST_KEEP_PROVIDER_ENV === "1") return;
  for (const key of Object.keys(env)) {
    if (KEPT_ENV.has(key) || KEPT_ENV_PREFIXES.some((prefix) => key.startsWith(prefix))) continue;
    if (PROVIDER_ENV_PREFIXES.some((prefix) => key.startsWith(prefix))) {
      delete env[key];
    }
  }
};

removeAmbientProviderEnv(process.env);
