import * as Effect from "effect/Effect";

// Runtimes started before NTPO_RUNTIME_ORIGIN existed still carry their SSH launch markers.
export const isSshProvisionedRuntime: Effect.Effect<boolean> = Effect.sync(
  () =>
    process.env.NTPO_RUNTIME_ORIGIN === "ssh" ||
    (process.env.NTPO_SSH_REPLACEMENT_ID ?? "") !== "" ||
    (process.env.SSH_CONNECTION ?? "") !== "",
);
