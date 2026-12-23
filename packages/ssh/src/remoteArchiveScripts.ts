// Release-archive download and unpack steps of the remote runner, interpolated into it verbatim.
export const REMOTE_ARCHIVE_FETCH = `  ntpo_fetch() {
    if [ -z "$NTPO_RELEASE_BASE_URL" ]; then
      printf 'NTPO does not download runtimes. Install the NTPO runtime %s on this host manually, then reconnect.\\n' "$NTPO_ARCHIVE_VERSION" >&2
      exit 1
    fi
    if command -v curl >/dev/null 2>&1; then curl -fsSL --connect-timeout 30 --max-time "$3" "$1" -o "$2"
    elif command -v wget >/dev/null 2>&1; then wget -q --timeout=30 --tries=1 "$1" -O "$2"
    else printf 'Remote host needs curl or wget to download %s.\\n' "$NTPO_ARCHIVE" >&2; exit 1
    fi || {
      printf 'Could not download the NTPO runtime %s from %s. If this host cannot reach the configured release mirror, install the NTPO runtime %s on it manually.\\n' "$NTPO_ARCHIVE_VERSION" "$1" "$NTPO_ARCHIVE_VERSION" >&2
      exit 1
    }
  }`;

export const REMOTE_ARCHIVE_EXTRACT = `  case "$NTPO_PLATFORM_KEY" in
    win32-*) "$(cygpath -S)/tar.exe" -xf "$NTPO_STAGING/$NTPO_ARCHIVE" -C "$NTPO_STAGING" --strip-components=1 ;; # GNU tar cannot read zip.
    *)
      if ! NTPO_TAR_ERROR="$(tar -xzf "$NTPO_STAGING/$NTPO_ARCHIVE" -C "$NTPO_STAGING" --strip-components=1 2>&1)"; then
        # Some tars (BusyBox) gunzip internally, so gzip is only blamed once extraction fails.
        if command -v gzip >/dev/null 2>&1; then printf '%s\\n' "$NTPO_TAR_ERROR" >&2
        else printf 'Remote host needs gzip to unpack %s. Install gzip on it and try again.\\n' "$NTPO_ARCHIVE" >&2
        fi
        exit 1
      fi ;;
  esac`;
