import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("@ntpo/shared/ntpoConnect", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@ntpo/shared/ntpoConnect")>()),
  isNtpoConnectEnabled: () => true,
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it("retains complete configured public Connect credentials when enabled", async () => {
  vi.stubEnv("NTPO_RELAY_URL", "https://relay.wp1.invalid");
  vi.stubEnv("NTPO_CLERK_PUBLISHABLE_KEY", "pk_test_Y2xlcmsud3AxLmludmFsaWQk");
  vi.stubEnv("NTPO_CLERK_CLI_OAUTH_CLIENT_ID", "oauth_wp1_synthetic");
  vi.resetModules();
  expect((await import("./publicConfig.ts")).hasCloudPublicConfig).toBe(true);
});

it("requires public credentials even when enabled", async () => {
  vi.stubEnv("NTPO_RELAY_URL", "");
  vi.stubEnv("NTPO_CLERK_PUBLISHABLE_KEY", "");
  vi.stubEnv("NTPO_CLERK_CLI_OAUTH_CLIENT_ID", "");
  vi.resetModules();
  expect((await import("./publicConfig.ts")).hasCloudPublicConfig).toBe(false);
});
