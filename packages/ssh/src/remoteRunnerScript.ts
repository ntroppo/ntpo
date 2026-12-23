import { REMOTE_ARCHIVE_EXTRACT, REMOTE_ARCHIVE_FETCH } from "./remoteArchiveScripts.ts";
import { REMOTE_RUNTIME_PUBLISH_SCRIPT } from "./runtimeInstallScripts.ts";

export const REMOTE_RUNNER_SCRIPT = `#!/bin/sh
set -eu
NTPO_NODE_SCRIPT_PATH=@@NTPO_NODE_SCRIPT_PATH@@
NTPO_ARCHIVE_VERSION=@@NTPO_ARCHIVE_VERSION@@
# End of the declarations ntpo reads without running this runner.
${REMOTE_RUNTIME_PUBLISH_SCRIPT}@@NTPO_NODE_ENV_SCRIPT@@
if [ -n "$NTPO_NODE_SCRIPT_PATH" ]; then
  # Dev mode: a source checkout on the remote. This is the only path that
  # needs Node, so Node discovery runs here and nowhere else.
  ensure_remote_node_path || true
  if ! command -v node >/dev/null 2>&1; then
    printf 'Remote host is missing node on PATH. Install Node or configure a supported version manager for non-interactive shells.\\n' >&2
    exit 1
  fi
  exec node "$NTPO_NODE_SCRIPT_PATH" "$@"
fi
if [ -z "$NTPO_ARCHIVE_VERSION" ]; then
  printf 'No NTPO release version was provided for the remote runtime.\\n' >&2
  exit 1
fi
NTPO_RELEASE_BASE_URL=@@NTPO_RELEASE_BASE_URL@@
NTPO_RUNTIME_DIR="$HOME/.ntpo/runtime/ntpo/versions/$NTPO_ARCHIVE_VERSION"
ntpo_runtime_ready() {
  [ -x "$NTPO_RUNTIME_DIR/ntpo" ] && [ "$(cat "$NTPO_RUNTIME_DIR/.install-complete" 2>/dev/null)" = "$NTPO_ARCHIVE_VERSION" ]
}
if ! ntpo_runtime_ready; then
  mkdir -p "$HOME/.ntpo/runtime/ntpo/versions"
  # Cleanup takes this mutex exclusively; installs may still run concurrently.
  if [ "$(uname -s)" = Linux ] && command -v flock >/dev/null 2>&1; then
    NTPO_MAINTENANCE="$HOME/.ntpo/runtime/ntpo/versions/.maintenance.lock"
    [ ! -L "$NTPO_MAINTENANCE" ] || exit 1
    exec 9>"$NTPO_MAINTENANCE"
    flock -w @@NTPO_ARCHIVE_LOCK_WAIT_SECONDS@@ -s 9
  fi
  NTPO_LOCK="$HOME/.ntpo/runtime/ntpo/versions/.$NTPO_ARCHIVE_VERSION.install.lock"
  # Publish a nonempty directory with an immutable pid and unique token by
  # same-filesystem rename. mv can nest it in an existing lock: only a token
  # at the lock root proves acquisition; losers clean their candidate and
  # retry. There is no mkdir-to-pid window at the shared lock path.
  # Reclaimers cd into the generation BEFORE reading its pid, and delete
  # only relative contents of that directory. The final rmdir cannot remove
  # a newer generation because every published lock is already nonempty.
  # A reclaim counts only once the lock is gone; a lock that cannot be
  # entered or emptied waits like a live one, so the timeout still applies.
  # Legacy pid-less locks retain their short grace period.
  NTPO_LOCK_CANDIDATE=""
  NTPO_LOCK_TOKEN=""
  NTPO_STAGING=""
  ntpo_remove_lock_contents() {
    find . ! -name . -prune -exec rm -rf {} \\; 2>/dev/null || true
    rmdir "$NTPO_LOCK" 2>/dev/null || [ ! -e "$NTPO_LOCK" ]
  }
  ntpo_lock_cleanup() {
    (
      cd "$NTPO_LOCK" 2>/dev/null || exit 0
      [ -n "$NTPO_LOCK_TOKEN" ] && [ -f "./$NTPO_LOCK_TOKEN" ] || exit 0
      ntpo_remove_lock_contents || true
    ) || true
    if [ -n "$NTPO_LOCK_CANDIDATE" ]; then
      rm -rf "$NTPO_LOCK_CANDIDATE" "$NTPO_LOCK/\${NTPO_LOCK_CANDIDATE##*/}"
    fi
    if [ -n "$NTPO_STAGING" ]; then ntpo_runtime_fs rm -rf "$NTPO_STAGING" || :; fi
  }
  trap 'ntpo_exit=$?; ntpo_lock_cleanup || true; exit "$ntpo_exit"' 0
  trap 'exit 1' 1 2 3 15
  ntpo_reclaim_lock() (
    if ! cd "$NTPO_LOCK" 2>/dev/null; then
      if [ -e "$NTPO_LOCK" ]; then exit 3; fi
      exit 0
    fi
    NTPO_LOCK_OWNER="$(cat pid 2>/dev/null || true)"
    if [ -n "$NTPO_LOCK_OWNER" ]; then
      if kill -0 "$NTPO_LOCK_OWNER" 2>/dev/null; then exit 2; fi
    elif [ "$NTPO_LOCK_UNOWNED" -lt 4 ]; then
      exit 1
    fi
    ntpo_remove_lock_contents || exit 3
  )
  NTPO_LOCK_WAITED=0
  NTPO_LOCK_UNOWNED=0
  while :; do
    NTPO_LOCK_CANDIDATE="$(mktemp -d "$NTPO_LOCK.candidate-$$-XXXXXX")"
    NTPO_LOCK_TOKEN="\${NTPO_LOCK_CANDIDATE##*/}"
    if { printf '%s\\n' "$$" > "$NTPO_LOCK_CANDIDATE/pid" &&
         : > "$NTPO_LOCK_CANDIDATE/$NTPO_LOCK_TOKEN"; } 2>/dev/null; then
      mv "$NTPO_LOCK_CANDIDATE" "$NTPO_LOCK" 2>/dev/null || true
      if [ -f "$NTPO_LOCK/$NTPO_LOCK_TOKEN" ]; then break; fi
    fi
    rm -rf "$NTPO_LOCK_CANDIDATE" "$NTPO_LOCK/$NTPO_LOCK_TOKEN"
    NTPO_LOCK_CANDIDATE=""
    if [ ! -e "$NTPO_LOCK" ]; then
      # Publication failed with no competing lock; wait so a persistent
      # failure reaches the timeout.
      :
    elif ntpo_reclaim_lock; then continue
    else
      NTPO_LOCK_STATUS=$?
      case "$NTPO_LOCK_STATUS" in
        1) NTPO_LOCK_UNOWNED=$((NTPO_LOCK_UNOWNED + 1)) ;;
        2) NTPO_LOCK_UNOWNED=0 ;;
      esac
    fi
    if [ "$NTPO_LOCK_WAITED" -ge @@NTPO_ARCHIVE_LOCK_WAIT_SECONDS@@ ]; then
      printf 'Another NTPO %s installation has held %s for too long.\\n' "$NTPO_ARCHIVE_VERSION" "$NTPO_LOCK" >&2
      exit 1
    fi
    sleep 1
    NTPO_LOCK_WAITED=$((NTPO_LOCK_WAITED + 1))
  done
fi
if ! ntpo_runtime_ready; then
  # Keep aligned with CLI_ARCHIVE_PLATFORM_KEYS in packages/shared/src/cliRelease.ts.
  case "$(uname -s) $(uname -m)" in
    "Darwin arm64") NTPO_PLATFORM_KEY="darwin-arm64" ;;
    "Linux arm64" | "Linux aarch64") NTPO_PLATFORM_KEY="linux-arm64" ;;
    "Linux x86_64" | "Linux amd64") NTPO_PLATFORM_KEY="linux-x64" ;;
    MINGW*" arm64" | MSYS*" arm64" | CYGWIN*" arm64" | MINGW*" aarch64" | MSYS*" aarch64" | CYGWIN*" aarch64") NTPO_PLATFORM_KEY="win32-arm64" ;;
    MINGW*" x86_64" | MSYS*" x86_64" | CYGWIN*" x86_64") NTPO_PLATFORM_KEY="win32-x64" ;;
    MINGW*" amd64" | MSYS*" amd64" | CYGWIN*" amd64") NTPO_PLATFORM_KEY="win32-x64" ;;
    *) printf 'Remote host %s %s has no NTPO release archive.\n' "$(uname -s)" "$(uname -m)" >&2; exit 1 ;;
  esac
  NTPO_ARCHIVE="ntpo-$NTPO_ARCHIVE_VERSION-$NTPO_PLATFORM_KEY.tar.gz"
  case "$NTPO_PLATFORM_KEY" in win32-*) NTPO_ARCHIVE="ntpo-$NTPO_ARCHIVE_VERSION-$NTPO_PLATFORM_KEY.zip" ;; esac
  case "$NTPO_PLATFORM_KEY" in
    win32-*) ;;
    *) if ! command -v tar >/dev/null 2>&1; then
      printf 'Remote host needs tar to unpack %s. Install tar on it and try again.\\n' "$NTPO_ARCHIVE" >&2
      exit 1
    fi ;;
  esac
  NTPO_STAGING="$(mktemp -d "$HOME/.ntpo/runtime/ntpo/versions/.staging-XXXXXX")"
${REMOTE_ARCHIVE_FETCH}
  ntpo_fetch "$NTPO_RELEASE_BASE_URL/v$NTPO_ARCHIVE_VERSION/SHA256SUMS" "$NTPO_STAGING/SHA256SUMS" @@NTPO_ARCHIVE_CHECKSUMS_SECONDS@@
  ntpo_fetch "$NTPO_RELEASE_BASE_URL/v$NTPO_ARCHIVE_VERSION/$NTPO_ARCHIVE" "$NTPO_STAGING/$NTPO_ARCHIVE" @@NTPO_ARCHIVE_DOWNLOAD_SECONDS@@
  NTPO_EXPECTED="$(grep " \\*\\{0,1\\}$NTPO_ARCHIVE$" "$NTPO_STAGING/SHA256SUMS" | cut -d' ' -f1)"
  if command -v sha256sum >/dev/null 2>&1; then
    NTPO_ACTUAL="$(sha256sum < "$NTPO_STAGING/$NTPO_ARCHIVE" | cut -d' ' -f1)"
  else
    NTPO_ACTUAL="$(shasum -a 256 < "$NTPO_STAGING/$NTPO_ARCHIVE" | cut -d' ' -f1)"
  fi
  if [ -z "$NTPO_EXPECTED" ] || [ "$NTPO_ACTUAL" != "$NTPO_EXPECTED" ]; then
    printf 'Checksum mismatch for %s.\\n' "$NTPO_ARCHIVE" >&2; exit 1
  fi
${REMOTE_ARCHIVE_EXTRACT}
  rm -f "$NTPO_STAGING/$NTPO_ARCHIVE" "$NTPO_STAGING/SHA256SUMS"
  # Verify the executable and exact version before replacing a runtime,
  # including a same-version directory whose completion marker is broken.
  if ! NTPO_STAGED_VERSION_OUTPUT="$("$NTPO_STAGING/ntpo" --version)"; then
    printf 'The NTPO runtime %s executable does not run on this host.\\n' "$NTPO_ARCHIVE_VERSION" >&2; exit 1
  fi
  if [ "$NTPO_STAGED_VERSION_OUTPUT" != "ntpo v$NTPO_ARCHIVE_VERSION" ]; then
    printf 'Cannot install the NTPO runtime %s: expected version %s, but the archive executable reported "%s". The existing runtime directory and completion marker have been left unchanged. Supply the correct requested archive in the local SSH runtime archive directory or release mirror, then retry.\\n' "$NTPO_ARCHIVE_VERSION" "$NTPO_ARCHIVE_VERSION" "$NTPO_STAGED_VERSION_OUTPUT" >&2
    exit 1
  fi
  if command -v shasum >/dev/null 2>&1; then
    NTPO_EXECUTABLE_SHA256="$(shasum -a 256 < "$NTPO_STAGING/ntpo" | cut -d' ' -f1)"
  else
    NTPO_EXECUTABLE_SHA256="$(sha256sum < "$NTPO_STAGING/ntpo" | cut -d' ' -f1)"
  fi
  case "$NTPO_EXECUTABLE_SHA256" in *[!0123456789abcdef]*|'') printf 'Could not verify the NTPO executable checksum.\\n' >&2; exit 1 ;; esac
  [ "\${#NTPO_EXECUTABLE_SHA256}" = 64 ] || { printf 'Could not verify the NTPO executable checksum.\\n' >&2; exit 1; }
  case "\${NTPO_SSH_ARCHIVE_SOURCE:-}" in
    bundle|cache|gh) NTPO_RECORD_SOURCE="$NTPO_SSH_ARCHIVE_SOURCE" ;;
    *) NTPO_RECORD_SOURCE=@@NTPO_DOWNLOAD_SOURCE@@ ;;
  esac
  printf '%s %s %s %s\\n' "$NTPO_ARCHIVE_VERSION" "$NTPO_EXPECTED" "$NTPO_EXECUTABLE_SHA256" "$NTPO_RECORD_SOURCE" > "$NTPO_STAGING/.install-record"
  printf '%s\\n' "$NTPO_ARCHIVE_VERSION" > "$NTPO_STAGING/.install-complete"
  ntpo_runtime_publish "$NTPO_STAGING" "$NTPO_RUNTIME_DIR" "$NTPO_ARCHIVE_VERSION"
fi
if [ -n "\${NTPO_LOCK:-}" ]; then
  ntpo_lock_cleanup
  trap - 0 1 2 3 15
fi
exec 9>&-
exec "$NTPO_RUNTIME_DIR/ntpo" "$@"
`;
