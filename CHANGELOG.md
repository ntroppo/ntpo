# Changelog

## v0.1.4 (2026-12-22)

UX polish release focused on remote SSH workflows, clearer tmux agent status, and streamlined navigation & settings.

### Highlights

- **Fleet redesign & tmux agent state.** Removed local CPU/RAM monitoring cards in favor of a compact one-line summary bar (`Waiting for reply` · `Working` · usage limits), reduced top tabs to `Devices & tasks` and `Fleet graph`, and simplified filters to `All` / `Waiting for reply` / `Working` with automatic attention-first sorting.
- **Live tmux status & preview.** Remote tmux panes now inspect bounded recent output to distinguish `Needs approval`, `Waiting for reply`, `Working`, `Running`, and `Idle`, with a one-line output preview directly in each session row.
- **Create projects on remote SSH servers.** The New Project computer picker now lists registered SSH hosts alongside connected environments and connects the selected host on demand before creating the project.
- **Home composer permissions.** Added the runtime mode / approval picker (`Supervised`, `Auto-accept edits`, `Auto`, `Full access`) directly to the Home composer so new threads inherit the chosen mode immediately.
- **Flat Settings sidebar & navigation polish.** Replaced nested Settings accordions with flat section headings (`General`, `Agents`, `Connections`, `Workspace`, `App`), removed the redundant `Text generation` settings section, and replaced the top-left `←` `→` icons with a single `← Back` button.
- **Crisp 16px brand icons.** Removed the distorted `micro` mark variant so `16×16` favicons, `.ico` frames, and tray icons preserve the full `ntpo` loop-and-stem silhouette.

## v0.1.3 (2026-12-21)

Public release targeting a Linux ARM64 CLI archive (with bundled web client) and source builds for Linux, macOS, and Windows. Verify downloaded archives against `SHA256SUMS` before extracting.

### Highlights

- **Research memory.** Search recorded evidence, locked decisions, and archived report summaries across projects while planning new studies.
- **Verifiable report library.** Group reports by project, view SVG charts alongside underlying CSV tables, add inline notes, and review local Markdown + CSV reports offline (`--ntpo-offline`).
- **Fleet & tmux view.** Group tmux windows by session and connect directly to terminals; smooth device-graph resizing.
- **Simplified settings & sidebar.** Streamlined Settings panels, removed legacy/decorative toggles (Liquid Glass, panel animation preview, legacy Plan/meter switches, ghq layout, auto-settle & snooze clutter, and manual sidebar drag-reordering), and synchronized translations across 9 locales.
- **Clean ntpo identity.** Completed full `ntpo` branding across code, docs, migrations, and native helpers, and removed unused relay/guest-link surfaces.

### Upgrading from v0.1.2

1. Back up your ntpo home, project configuration, and SSH configuration before upgrading. Update linked servers and clients together and close older browser tabs.
2. Sign in again and generate fresh pairing links with `ntpo pair`. Update external integrations to send `x-ntpo-tool-listing` and use `<ntpo_skill>` for attached skills.
3. v0.1.2 used earlier stored names for configuration, pairing links, and bot workspaces. Start v0.1.3 with a clean data directory and pair again.

## v0.1.2 (2026-12-10)

Initial Linux ARM64 CLI archive (`2583c7dd`) with runtime manifest and `SHA256SUMS`.
