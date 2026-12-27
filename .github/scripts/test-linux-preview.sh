#!/usr/bin/env bash
set -euo pipefail

fail() {
  echo "Linux preview verification failed: $*" >&2
  exit 1
}

[[ ${RUNNER_ENVIRONMENT:-} == github-hosted && ${GITHUB_ACTIONS:-} == true ]] ||
  fail "Run this test only on a GitHub-hosted runner."
[[ ${PREVIEW_VERSION:-} =~ ^[0-9]+\.[0-9]+\.[0-9]+-preview\.[0-9]{8}\.[0-9]+$ ]] ||
  fail "Expected an NTPO Linux preview version."

require_file() {
  [[ -f "$1" && -s "$1" ]] || fail "Missing or empty file: $1"
}

cd "$GITHUB_WORKSPACE"
appimage="NTPO-${PREVIEW_VERSION}-x86_64.AppImage"
deb="NTPO-${PREVIEW_VERSION}-amd64.deb"
require_file "release/$appimage"
require_file "release/$deb"

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
image_path="$PWD/release/$appimage"
chmod +x "$image_path"
(cd "$tmp" && "$image_path" --appimage-extract >/dev/null)
root="$tmp/squashfs-root"
require_file "$root/resources/app.asar"

arch=$(dpkg-deb --field "release/$deb" Architecture)
[[ "$arch" == amd64 ]] || fail "Expected an amd64 .deb, got $arch."
dpkg-deb -x "release/$deb" "$tmp/deb"
deb_app=$(find "$tmp/deb" -type f -path '*/resources/app.asar')
require_file "$deb_app"
deb_resources=$(dirname "$deb_app")

archives=(app.asar)
if [[ -e "$root/resources/server.asar" || -e "$deb_resources/server.asar" ]]; then
  require_file "$root/resources/server.asar"
  require_file "$deb_resources/server.asar"
  archives+=(server.asar)
else
  # Linux bundles the server in app.asar. Only Windows currently ships a separate sidecar.
  (cd scripts && node --input-type=module - "$root/resources/app.asar" <<'JS'
import { statFile } from "@electron/asar";
const entry = "apps/server/dist/bin.mjs";
if (!(statFile(process.argv[2], entry).size > 0)) throw new Error(`Missing or empty ${entry}`);
JS
  )
fi
(cd "$root/resources" && sha256sum "${archives[@]}") |
  (cd "$deb_resources" && sha256sum -c -)

binary="$root/ntpo"
if [[ ! -f "$binary" || ! -x "$binary" ]]; then
  ls -la "$root" >&2
  fail "Missing or non-executable desktop binary: $binary"
fi
command -v xvfb-run >/dev/null || fail "Install xvfb to run the headless desktop smoke test."
xvfb-run -a -s "-screen 0 1440x900x24" env \
  REVIEW_BINARY="$binary" REVIEW_CAPTURES="${GITHUB_WORKSPACE}/review-captures/linux" \
  node apps/desktop/scripts/workbench-smoke.mjs

cd release
sha256sum "$appimage" "$deb" > SHA256SUMS
while read -r sha256 file; do
  jq -n --arg file "$file" --arg sha256 "$sha256" \
    --argjson bytes "$(stat -c %s "$file")" '{$file, $sha256, $bytes}'
done < SHA256SUMS | jq -s \
  --arg version "$PREVIEW_VERSION" \
  --arg source "$GITHUB_SHA" \
  --arg run "$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID" \
  '{$version, architecture: "x64", $source, $run, files: .}' > checksums.json
require_file SHA256SUMS
require_file checksums.json
sha256sum -c SHA256SUMS
cat checksums.json
