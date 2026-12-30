# External tools (MCP) and skills

ntpo can give its agents MCP servers and skills of its own, on top of the ones
each provider already has. You set them up once per environment, and every
supported provider gets them in new threads. They live on the machine that runs
the environment, so a remote environment uses its own servers and skills.

This is the opposite direction of [outside agents](./outside-agents.md), which
lets agents outside ntpo call into it.

## Connect external tools

In **Settings → Integrations → External tools**, add an MCP server for the selected
environment: a program to run (stdio) or an HTTPS address (HTTP). Put tokens in
environment variables or headers; ntpo stores those values as secrets and shows
them masked. Don't put secrets in the address itself.

Servers apply to threads started after you add them. Agents see each one as
`<name>_ntpo`.

| Provider                       | stdio | HTTP |
| ------------------------------ | ----- | ---- |
| Codex, Claude, Cursor          | Yes   | Yes  |
| ACP agents (Grok, Antigravity) | Yes   | No   |
| OpenCode, Pi, cloud agents     | No    | No   |

If a provider already has its own server with exactly the same name, Codex keeps
its own and skips ntpo's, Claude uses ntpo's, and Cursor and ACP agents decide
for themselves. Names ending in `_ntpo` are ntpo's, so avoid them in provider
settings.

## Add skills

A skill is a folder with a `SKILL.md` file that tells an agent how to do one kind
of work. In **Settings → Skills**, choose **Add skill** and paste one of:

- a GitHub address: a public repository, or one folder in it. If it holds several
  skills, choose which ones to install.
- the path of a folder on the machine that runs the environment. ntpo links to the
  folder instead of copying it, so your edits there apply right away.

Before anything is installed, ntpo shows what the skill is for and which files it
contains, including programs an agent could run. Skills from other people can tell an
agent to do anything it is allowed to do, so read ones you don't know. What you were
shown is exactly the version that gets installed. Adding from GitHub needs Git on that
machine; private repositories are not supported.

When the GitHub version changes, **Update** appears next to the skill. ntpo never
updates a skill on its own, and updating replaces changes you made to its files.

You can also put a skill folder in the ntpo skills folder yourself (normally
`~/.ntpo/skills`). The folder name must use lowercase letters, digits, and hyphens.

Call a skill in a message with `$ntpo:<folder-name>`. The composer's `$`
menu lists ntpo skills with a **ntpo** badge, next to the provider's own skills.
ntpo reads the skill when you send the message, so edits apply right away.

Turn a skill off or delete it on the same page. Deleting removes the folder; for a
folder of your own, only the link is removed. The page also lists the skills already in
an agent's own folder, such as Claude's or Codex's. Manage those in that agent.

A message carries up to eight ntpo skills. Very long skills are shortened, and
the agent is told where to read the full file.
