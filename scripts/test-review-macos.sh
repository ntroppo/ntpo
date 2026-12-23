#!/bin/bash
# Run from the repository root on an Apple Silicon test machine.
set -euo pipefail
dist="$PWD/review-dist"
evidence="$PWD/review-evidence"
mkdir -p "$evidence"
sw_vers | tee "$evidence/os.txt"
uname -m | tee -a "$evidence/os.txt"
sysctl -n machdep.cpu.brand_string | tee -a "$evidence/os.txt"
test "$(uname -m)" = arm64
shopt -s nullglob
zip=("$dist"/*.zip)
dmg=("$dist"/*.dmg)
test "${#zip[@]}" = 1 && test "${#dmg[@]}" = 1 || { echo 'Expected one DMG and one ZIP'; exit 1; }
(cd "$dist" && shasum -a 256 ./*.dmg ./*.zip) | tee "$evidence/SHA256SUMS"
hdiutil verify "${dmg[0]}" > "$evidence/dmg-verify.log"

root=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/ntpo 한글 경로 (1).XXXXXX")
mkdir "$root/zip" "$root/dmg" "$root/mount"
ditto -x -k "${zip[0]}" "$root/zip"
hdiutil attach "${dmg[0]}" -nobrowse -readonly -mountpoint "$root/mount"
trap 'hdiutil detach "$root/mount"' EXIT
mounted=("$root/mount"/*.app)
test "${#mounted[@]}" = 1
ditto "${mounted[0]}" "$root/dmg/$(basename "${mounted[0]}")"
hdiutil detach "$root/mount"
trap - EXIT

for kind in zip dmg; do
  export REVIEW_EVIDENCE="$evidence/$kind"
  mkdir -p "$REVIEW_EVIDENCE"
  apps=("$root/$kind"/*.app)
  test "${#apps[@]}" = 1
  bundle="${apps[0]}"
  name=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$bundle/Contents/Info.plist")
  export REVIEW_BINARY="$bundle/Contents/MacOS/$name"
  {
    /usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$bundle/Contents/Info.plist"
    file "$REVIEW_BINARY"
    shasum -a 256 "$REVIEW_BINARY"
    lipo "$REVIEW_BINARY" -verify_arch arm64
    codesign --verify --deep --strict "$bundle"
    codesign -dv --verbose=4 "$bundle"
  } 2>&1 | tee "$REVIEW_EVIDENCE/bundle.log"
  grep -q '^Signature=adhoc' "$REVIEW_EVIDENCE/bundle.log"
  node scripts/verify-review-package.mjs | tee "$REVIEW_EVIDENCE/package.log"
  while IFS= read -r -d '' module; do
    lipo "$module" -verify_arch arm64
  done < <(find "$bundle/Contents/Resources/app.asar.unpacked" -name 'keyring.darwin-arm64.node' -print0)
  node apps/desktop/scripts/workbench-acceptance.mjs 2>&1 | tee "$REVIEW_EVIDENCE/acceptance.log"
  if [[ "$kind" == zip ]]; then
    node apps/desktop/scripts/workbench-smoke.mjs 2>&1 | tee "$REVIEW_EVIDENCE/smoke.log"
    node scripts/workbench-perf.mjs 2>&1 | tee "$REVIEW_EVIDENCE/performance.log"
  fi
done
