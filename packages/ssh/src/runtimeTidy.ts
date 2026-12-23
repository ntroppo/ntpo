import type * as Digest from "effect/crypto/Digest";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import type { ChildProcessSpawner } from "effect/process";
import { shellSingleQuote, type PreparedRemoteRuntime } from "./remoteRuntime.ts";
import { REMOTE_PROTOCOL_TOKEN_SCRIPT, REMOTE_RUNNER_HINT_SCRIPT } from "./runtimeFactsScripts.ts";
import {
  REMOTE_RUNTIME_CLEANUP_SCRIPT,
  REMOTE_RUNTIME_FACT_WARMUP_SCRIPT,
  REMOTE_WINDOWS_RUNTIME_SWEEP_SCRIPT,
} from "./runtimeMaintenanceScripts.ts";
import { REMOTE_REPLACEMENT_LOCK_SCRIPT } from "./runtimeOwnershipScripts.ts";

/** Work a fresh install leaves behind: old runtimes to remove, and facts the next reconnect reads. */
export type RuntimeTidy = Effect.Effect<
  PreparedRemoteRuntime,
  never,
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
>;

export const buildRuntimeTidyScript = ({
  selected,
  stateKey,
  remotePort,
  reconnectProbeScript,
}: {
  readonly selected: PreparedRemoteRuntime;
  readonly stateKey: string;
  readonly remotePort: number;
  readonly reconnectProbeScript: string;
}): string => `set -eu
DEFAULT_SERVER_HOME="$HOME/.ntpo"
STATE_DIR="$DEFAULT_SERVER_HOME/ssh-launch/${stateKey}"
DEFAULT_RUNTIME_FILE="$DEFAULT_SERVER_HOME/userdata/server-runtime.json"
PID_FILE="$STATE_DIR/pid"; PORT_FILE="$STATE_DIR/port"; RUNNER_FILE="$STATE_DIR/run-ntpo.sh"
SELECTED_VERSION=${shellSingleQuote(selected.version ?? "")}
REQUESTED_VERSION=${shellSingleQuote(selected.requestedVersion ?? "")}
REMOTE_PORT=${remotePort}; NTPO_ARCHIVE_MODE=1
${REMOTE_PROTOCOL_TOKEN_SCRIPT}
${REMOTE_RUNNER_HINT_SCRIPT}
${REMOTE_REPLACEMENT_LOCK_SCRIPT}
trap 'release_recovery_lock; release_replacement_lock' EXIT
trap 'exit 1' HUP INT TERM
${REMOTE_WINDOWS_RUNTIME_SWEEP_SCRIPT}
if [ -e "$LOCK" ] || [ -L "$LOCK" ] || ! acquire_replacement_lock; then
  printf 'ssh.runtime.cleanup.skipped replacement lock held\\n' >&2
  exit 0
fi
${REMOTE_RUNTIME_CLEANUP_SCRIPT}
release_recovery_lock
release_replacement_lock
# Cleanup gets the full deadline under the mutex; only optional fact warming uses what remains.
${REMOTE_RUNTIME_FACT_WARMUP_SCRIPT}
# A fresh install could not be keyed before warm-up; return its baseline in this round trip.
${reconnectProbeScript}
if probe_output="$(reconnect_probe capture)"; then printf 'NTPO_RECONNECT_PROBE=%s\\n' "$probe_output"; fi`;
