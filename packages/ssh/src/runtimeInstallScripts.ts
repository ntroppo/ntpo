import { shellSingleQuote } from "./remoteRuntime.ts";
import { SshLaunchError } from "./errors.ts";

export const REMOTE_RUNTIME_PUBLISH_SCRIPT = String.raw`ntpo_runtime_fs() (
  case "$(uname -s)" in
    MINGW* | MSYS* | CYGWIN*) ;;
    *) "$@"; exit $? ;;
  esac
  # mv nests a stage in an existing directory; GNU -T renames onto an empty one, refuses the rest.
  if [ "$1" = mv ]; then set -- mv -T "$2" "$3"; fi
  for delay in 0 1 2 4 8 10 10 10; do
    [ "$delay" = 0 ] || sleep "$delay"
    if [ "$2" = -T ] && { [ -e "$4" ] || [ -L "$4" ]; }; then
      printf 'Cannot publish %s: %s already exists.\n' "$3" "$4" >&2; exit 1
    fi
    if output="$(LC_ALL=C "$@" 2>&1)"; then
      [ -z "$output" ] || printf '%s\n' "$output"
      exit 0
    else
      status=$?
    fi
    case "$output" in
      *'Permission denied'* | *'Device or resource busy'* | *'Access is denied'*) ;;
      *) printf '%s\n' "$output" >&2; exit "$status" ;;
    esac
  done
  printf '%s\n' "$output" >&2
  printf '%s\n' 'An antivirus/real-time scan may be locking the new runtime executable. Consider excluding %USERPROFILE%\.ntpo\runtime, then retry.' >&2
  exit "$status"
)
ntpo_runtime_publish() {
  # Another installer may have completed this version during extraction on Windows; keep it.
  case "$(uname -s)" in
    MINGW* | MSYS* | CYGWIN*)
      if [ -x "$2/ntpo" ] && [ "$(cat "$2/.install-complete" 2>/dev/null)" = "$3" ]; then
        rm -rf "$1" 2>/dev/null || :; return 0
      fi ;;
  esac
  ntpo_runtime_fs rm -rf "$2"
  ntpo_runtime_fs mv "$1" "$2"
}
`;

export function replaceRunnerAcquisitionBlock(
  script: string,
  replace: (block: string) => string,
): string {
  const startAnchor = '  ntpo_fetch "$NTPO_RELEASE_BASE_URL/v$NTPO_ARCHIVE_VERSION/SHA256SUMS"';
  const endAnchor = "  if command -v sha256sum >/dev/null 2>&1; then";
  const start = script.indexOf(startAnchor);
  const end = script.indexOf(endAnchor);
  if (
    start < 0 ||
    end <= start ||
    script.indexOf(startAnchor, start + 1) !== -1 ||
    script.indexOf(endAnchor, end + 1) !== -1
  ) {
    throw new SshLaunchError({ message: "acquisition block no longer matches", stdout: "" });
  }
  return script.slice(0, start) + replace(script.slice(start, end)) + script.slice(end);
}

// curl --retry and wget --tries back off only on transient failures (timeouts, 408, 429,
// 5xx), so a 404 or a host without DNS fails at once and the client uploads instead.
export const REMOTE_HOST_FETCH_FUNCTION = `  ntpo_host_fetch() {
    if [ -z "$NTPO_RELEASE_BASE_URL" ]; then
      printf 'NTPO does not download runtimes.\\n' >&2
      return 1
    fi
    if command -v curl >/dev/null 2>&1; then
      curl -fsSL --connect-timeout 10 --retry 2 --max-time "$3" "$1" -o "$2" && return 0
    elif command -v wget >/dev/null 2>&1; then
      if wget --help 2>&1 | grep -q -- --retry-on-http-error; then
        wget -q --timeout=30 --tries=3 --waitretry=2 --retry-on-http-error=408,429,500,502,503,504 "$1" -O "$2" && return 0
      else
        wget -q --timeout=30 --tries=3 --waitretry=2 "$1" -O "$2" && return 0
      fi
    else
      printf 'Remote host needs curl or wget to download %s.\\n' "$NTPO_ARCHIVE" >&2
      return 1
    fi
    printf 'Remote host could not download %s.\\n' "$1" >&2
    return 1
  }
`;

/**
 * The SSH invocation that runs the upload script with the archive on stdin. Windows OpenSSH
 * truncates a remote command near 8 KiB, so a Windows host reads the script from the front of
 * stdin, ahead of the archive. dd reads it a byte at a time: a buffered reader such as BSD head
 * would also consume the start of the archive.
 */
export function remoteUploadCommand(
  script: string,
  archive: Uint8Array,
  platform: "darwin" | "linux" | "win32",
  stdinSuffix?: Uint8Array,
): {
  readonly remoteCommandArgs: ReadonlyArray<string>;
  readonly stdin: Uint8Array;
  readonly stdinSuffix?: Uint8Array;
  readonly archiveOffset: number;
  readonly archiveLength: number;
} {
  const archiveLength = archive.byteLength + (stdinSuffix?.byteLength ?? 0);
  const suffix = stdinSuffix === undefined ? {} : { stdinSuffix };
  if (platform !== "win32") {
    return {
      remoteCommandArgs: ["sh", "-c", shellSingleQuote(script)],
      stdin: archive,
      archiveOffset: 0,
      archiveLength,
      ...suffix,
    };
  }
  const scriptBytes = new TextEncoder().encode(script);
  const stdin = new Uint8Array(scriptBytes.byteLength + archive.byteLength);
  stdin.set(scriptBytes);
  stdin.set(archive, scriptBytes.byteLength);
  const bootstrap = `upload_script="$(mktemp)" && dd bs=1 count=${scriptBytes.byteLength} of="$upload_script" 2>/dev/null && sh "$upload_script"; upload_status=$?; rm -f "$upload_script"; exit "$upload_status"`;
  return {
    remoteCommandArgs: ["sh", "-c", shellSingleQuote(bootstrap)],
    stdin,
    archiveOffset: scriptBytes.byteLength,
    archiveLength,
    ...suffix,
  };
}
