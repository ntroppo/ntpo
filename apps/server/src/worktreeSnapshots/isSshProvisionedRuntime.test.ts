import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { vi } from "vite-plus/test";
import { isSshProvisionedRuntime } from "./isSshProvisionedRuntime.ts";

it.effect("detects the SSH launch origin", () =>
  Effect.gen(function* () {
    const markers = {
      NTPO_RUNTIME_ORIGIN: "ssh",
      NTPO_SSH_REPLACEMENT_ID: "replacement-test",
      SSH_CONNECTION: "192.0.2.1 2222 192.0.2.2 22",
    };
    try {
      for (const name of [
        ...Object.keys(markers),
        ...Object.keys(process.env).filter((key) => key.startsWith("SSH_")),
      ]) {
        vi.stubEnv(name, undefined);
      }
      assert.isFalse(yield* isSshProvisionedRuntime);
      for (const [name, value] of Object.entries(markers)) {
        vi.stubEnv(name, value);
        assert.isTrue(yield* isSshProvisionedRuntime);
        vi.stubEnv(name, undefined);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  }),
);
