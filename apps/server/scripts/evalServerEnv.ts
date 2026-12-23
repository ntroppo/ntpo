/** A fixture server's environment. NTPO_HOME outranks the bootstrap home, so an inherited one could reach real state. */
export const evalServerEnv = (base: NodeJS.ProcessEnv, ntpoHome: string): NodeJS.ProcessEnv => ({
  ...base,
  NTPO_HOME: ntpoHome,
  NTPO_TELEMETRY_ENABLED: "false",
});
