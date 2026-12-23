# Mac release runner

The current release plan covers unsigned Linux ARM64 CLI downloads. A macOS installer requires a separate review. See the [release checklist](./release.md).
The manual [local review workflow](../../.github/workflows/review.yml) uses a GitHub-hosted
`macos-15` runner for Apple Silicon preview builds. It checks the ad-hoc signature, extracts
the ZIP, mounts the DMG read-only and runs both copies with disposable offline profiles.
The [review checklist](../user/review-pilot-checklist.md) describes the evidence and manual checks.

This job has read-only repository permissions. It needs no Developer ID or notarization credentials
and publishes no release. See [Release](./release.md) for distribution signing and notarization.

For a future signed macOS build, import your own Developer ID Application certificate and private key into the build user's login keychain. Set `APPLE_TEAM_ID` to your Apple Developer Team ID or pass it with `--team`. The repository provides no default team.

Run `bash scripts/ntpo-mac-runner/preflight.sh --offline` on the Mac to check local prerequisites. Omit `--offline` to check the notary service with your keychain profile. A missing or malformed team ID stops the check before any keychain access. Keep signing and notarization checks enabled for signed releases.

The separate `install-runner.sh` script registers a GitHub Actions runner. It is not needed for the Linux CLI archive.
