<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/readme/wordmark-dark.svg">
    <img alt="ntpo" src="./assets/readme/wordmark-light.svg" width="300">
  </picture>
</p>

# ntpo

**A human-led research workspace for running experiments with coding agents on your own machines.**

Start with a question, lock the metric and budget, let agents propose concrete plans, run experiments locally or over SSH, and trace every number in the final report back to the raw data.

The name comes from the tempo marking _allegro ma non troppo_: **fast, but not too fast.**

![The Research composer with a question about batch size, latency and accuracy](./assets/readme/research-quickstart.png)

---

## Why ntpo?

Ordinary coding-agent chats optimize for speed, not rigor: an agent runs off, edits files, prints a summary, and leaves you wondering which run produced which number—or whether the baseline even matched.

| Plain coding-agent chat                                      | **ntpo**                                                                           |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Starts coding before goals, metrics, or baselines are agreed | Pins **goal, metric, baseline, and budget** before execution                       |
| Free-form back-and-forth with hidden assumptions             | **2–4 concrete options** at every key decision (+ hold / custom answer)            |
| Tied to one terminal or fragile local session                | Runs in isolated Git worktrees or on **SSH hosts in the background**               |
| Easy to lose track of numbers across runs                    | **Automatic checks** separate execution, baseline, metric, and support             |
| Static text summary at the end of a chat                     | **Versioned reports** with SVG charts, diffs, inline comments, and source CSV rows |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/readme/flow-dark.svg">
    <img alt="The ntpo research loop: you set a goal, metric and scope; agents propose a plan with 2 to 4 options; you decide; the run happens in the background on this machine or an SSH host; automatic checks and a versioned report follow; you make the next decision, which leads to a follow-up plan or a new direction." src="./assets/readme/flow-light.svg" width="100%">
  </picture>
</p>

---

## Core features

- **Structured Research Loop.** State a hypothesis and what counts as evidence. Agents interview you to clarify scope, propose 2–4 concrete plans, and wait for your approval before running. Approving twice never runs anything twice.
- **Experiments on your own machines (Local + SSH).** Approved runs execute in an isolated Git worktree, project directory, or remote SSH host in the background—and keep going if you close the app. Built-in SSH preflight checks connectivity, resources, Node.js, and Git.
- **Automatic checks & multi-collector metrics.** Collect results from stdout (`metric=<value>`), structured JSON (`$NTPO_METRICS_FILE` or `NTPO_METRICS_JSON:`), multi-sample runs, or MCP tools. ntpo checks execution evidence, baseline comparability, unit consistency, and application-level budgets.
- **Verifiable reports & offline review.** Every study produces a versioned report with SVG comparison and progression charts, revision-to-revision diffs, inline comments, and direct links from any chart or number to the underlying CSV row. The **Reports** library (`/review`) is part of the desktop app; launch it with `--ntpo-offline` to review local Markdown + CSV reports without a chat server.
- **Research memory.** Search past evidence, locked decisions, and archived reports across projects when planning your next experiment.
- **Fleet & focused workspace.** Monitor your machines, running agents, and tmux sessions from one view. The default workspace stays focused on research; optional modules (**Notes**, **Pull Requests**) can be toggled anytime in **Settings → General → Feature visibility**.
- **Bring your own agents.** Works with the coding agent CLIs you already use—**Claude Code**, **Codex**, **OpenCode**, **Cursor**, **Antigravity**, **Pi**, and **Grok**—running on your own machines and accounts.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/readme/machines-dark.svg">
    <img alt="The ntpo app talks to an ntpo server over a paired session. The server keeps studies and decisions, the budget ledger, the placement policy and the reports, and dispatches detached runs to this machine or to SSH hosts." src="./assets/readme/machines-light.svg" width="100%">
  </picture>
</p>

---

## 3-minute quickstart

Requires **Node.js 26.12.1** and **pnpm 12.14.0** for a source checkout (Linux ARM64 users can also download the prebuilt [CLI archive](./docs/user/install.md#command-line) from GitHub Releases).

1. **Clone and install**

   ```bash
   git clone https://github.com/ntroppo/ntpo.git
   cd ntpo
   pnpm install --frozen-lockfile
   ```

2. **Start the server and web app**

   ```bash
   pnpm run dev --home-dir "$(mktemp -d)" --no-seed --no-watch
   ```

   Open the local pairing URL printed in the terminal (keep the link private). For ongoing use, replace `$(mktemp -d)` with a persistent folder, or run `pnpm run dev:desktop` for the Electron desktop app.

3. **Connect a provider & start a study**

   Open **Settings → Providers** to connect Claude Code, Codex, or another supported CLI, then go to **New chat → Research**, select a project and model, enter your question, and choose **Start interview**.

See [Research studies](./docs/user/research-studies.md) and [Install ntpo](./docs/user/install.md) for full setup and remote SSH instructions.

---

## Current status

- **Available now:** Full research loop (local & SSH), versioned reports with CSV table review (including offline desktop mode), research memory, Fleet & tmux monitoring, web client, CLI archive (Linux ARM64), source builds for Linux, macOS, and Windows, and unsigned Windows x64 preview builds that update themselves.
- **Not in this release:** Signed desktop installers and auto-updates outside the Windows preview, managed ntpo Connect relay, and native mobile apps.
- Budgets are application-level limits, not physical CPU or GPU limits.

## Documentation & community

- [User guides](./docs/README.md) — installation, research studies, providers, remote SSH, and shortcuts
- [Changelog](./CHANGELOG.md) — release highlights and upgrade notes
- [Contributing](./CONTRIBUTING.md) & [Development runbook](./docs/operations/development.md)
- [Security policy](./SECURITY.md)
