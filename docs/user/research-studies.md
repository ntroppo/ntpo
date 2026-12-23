# Research studies

A study tests a hypothesis or empirical question by running a baseline command, an experiment
or analysis command and an optional follow-up command on the targets you allow, within a budget
you set — whether you work on ML models, statistical analyses, bioinformatics pipelines, or
computational simulations. Review the proposed commands and approve the plan before a run.
Commands can report results as `metric=<number>` / `<metric name>=<number>`, structured JSON via
`$NTPO_METRICS_FILE` or an inline `NTPO_METRICS_JSON: {...}` line, or through the agent MCP tool
`ntpo_research_study_record_metrics`.

## Running a study on Windows

Install [Git for Windows](https://gitforwindows.org/) with Git Bash and check that
`git --version` works in PowerShell. Restart NTPO after installation. Local steps use
Git Bash's `sh`. Use a drive path such as `D:\My experiments` for the project and NTPO data.
A network share written as `\\server\share` cannot be used as a local run directory.
If Git Bash is missing or the path format is unsupported, your plan stays open and
no budget is reserved. Offline report review does not need Git.

For a first check, choose an empty sandbox and a lower-is-better metric named `median_ms`.
Use `echo median_ms=12` as the baseline and `echo median_ms=9` as the experiment.
These commands print sample values so you can verify the report without installing
an experiment toolchain.

## Review results before the next run

On desktop, choose **Open report** from Home or the report list to pick files.
You can select a report and its data together. Check the name and files in
the preview. Use **Choose again** to replace the selection or **Import** to
save a copy. Canceling the file picker leaves you where you started.

From the report list, choose **Review menu (⋯) → Other ways to open** to
paste text, watch a local folder, import from SSH or join a teammate’s project.
For a watched folder, confirm the first import. When new files stop changing,
preview them and confirm what to import. From a chat’s changed files,
**Open in review** opens a preview directly.

Open a saved report from its row. Select the title (**Reports** on narrow
screens) to switch reports by name and modification date. To find an archived
report, return to the list and choose **Review menu → Archive**.

Press **Ctrl+F** (**Cmd+F** on Mac) to find text in the current Markdown report
or its source. Use **Review menu (⋯) → Search** to search the project and select
**Include past records** to search its history. In the same menu, choose
**Version** to switch versions or **Compare changes** to inspect changed files,
values and affected claims.

Select a passage to copy it with the usual shortcut or right-click menu.
For active reports linked to a project, **Ask AI** prepares a chat draft with
the file name and passage. Review it before sending.

To ask for experiment ideas, select text in the report or its Markdown source
and choose **Review menu → Copy next experiment request**. The copied request
quotes the passage and asks for two or three options. Copying it sets no
parameters, sends no message and starts no run.

If this version has saved claims, open one under **Review summary** or choose
**Review menu → Review**. You can edit the claim, link evidence and record your
decision, including offline. Close the review panel to return to the report.

With a claim open in desktop Review, choose **Plan next experiment** to review
a draft based on the current question, comparison and files. Check the goal and
use **Edit details** to change assumptions such as the time limit. In a linked
project, **Open as chat draft** confirms the plan and puts the request in Chat.
Nothing is sent or run until you take further action. For AI suggestions based
on a completed study, use [the research board](#monitor-a-run-and-choose-the-next-experiment).

## Read the report and tables together

In desktop Review, import a Markdown file and its CSV files in the same version.
**Files → Combined report** shows the article, calculations and charts together.
With a Markdown file open, choose **Files → View source** to read the original
text and **Source → Back to reading** to return.

KaTeX renders inline `$x$` and display `$$...$$` math at the original text.
The reader adds a fraction below each condition-checked comparison with a positive
baseline. Percentage-point changes and nonpositive baselines use subtraction.

In **Files**, open a CSV to see its rows. **Visible columns** and **Graph**
start collapsed. Expand either to choose columns or plot the data. Use
**Show full precision** to see the original values. **Save report** writes a new
Markdown file with equations, chart values and table summaries.

Select a CSV cell to see its value. Open the selection menu to link the
cell to a saved claim or ask a question when those actions are available.
Press Escape to clear the selection.

Open **Compare conditions** on a saved comparison to see its results first.
If conditions differ or a value is missing, the table shows just those
fields side by side. Raw measurements alone cannot establish an improvement.
If the version includes a CSV, choose **Change conditions** to edit the comparison.

An agent can include an optional `ntpo-ui.json` in the import. Review reads it offline
and never calls a model when opening a report. Here is an example for a Markdown
paragraph containing “Response time by task” and another containing “Accuracy by task”.

```json
{
  "version": 1,
  "blocks": [
    {
      "kind": "paired",
      "file": "latency.csv",
      "column": "mean (ms)",
      "base": "A",
      "next": "B",
      "after": "Response time by task"
    },
    {
      "kind": "bars",
      "file": "scores.csv",
      "column": "difference (pp)",
      "emphasis": { "column": "adjusted significant", "value": "yes" },
      "after": "Accuracy by task"
    }
  ]
}
```

Use a unique excerpt on a single line for each placement. Choose one chart per CSV
and up to 16 blocks in 16 KiB. Charts use up to eight complete rows with unique
labels in the first column. Paired rows such as `task · A` and `task · B` plot A
minus B. Bars include every row and can highlight matches in another visible
column. The app reads measurements from the CSV. Invalid references fall back to
the regular table summary. For a previously imported version, a local agent can
place the same layout under `review/views/<version hash>.json` in the ntpo data
directory. The imported layout takes precedence.

The summary scans all records for up to eight numeric metrics among the first 128 columns.
It skips hidden columns and common ID and setup fields. Tables with mixed values in a
`unit` column stay separate from numeric comparisons. Check the source for missing data,
measurement conditions and ties before making a decision.

In **Fleet graph**, select an SSH host to inspect its tmux sessions. A local SSH alias
identifies a configured destination. Listing it does not start a remote service or
confirm that a job is running.

## Start with a question

On **Home**, choose **Research**, enter your question and select **Start interview**.
Choose a suggested answer or write your own. You can revisit a question or finish
early. Edit the brief before choosing **Start research with this brief**. This
sends the brief to chat. It does not authorize a run.

In **General**, the up arrow (**Send**) sends your message directly to chat.
An existing research review draft also uses **Send** and skips the interview.
When the desktop Home list is empty, choose **Research** to see **Continue
existing research** and **Open report** below the question.

Home saves your question on this device for the selected project or the
project-free workspace on that machine. Switch back to pick up another draft.
Use **Clear question** to discard it. Review excerpts stay in the current window.

## Find work that needs you

Home groups your studies, reports and active conversations by project, putting items that need
your decision at the top of each project and ordering projects by pending work and recent
activity.
On desktop Home, use the **⋯** menu to show or hide active chats and chats
awaiting a reply. The change applies immediately on this device.

Click anywhere on a study, chat or report row, or focus the row and press Enter.
This opens the relevant experiment, conversation or review step so you can
inspect a run or respond to a request. Opening a row never sends a message or
grants approval. Use `Ctrl+K` to search by title, project, question, hypothesis,
note, run ID or SSH alias. **Open report** imports Markdown and CSV evidence for
offline review without requiring a GPU or remote server.

## Design a study

Open **Research board** from the conversation when you need it. In the interview,
choose whether the agent may inspect project files and whether you want multiple-choice
questions. **Send** asks the agent to prepare a design in chat. Review the
hypothesis, assumptions, commands and sample count before creating a plan.
**More study tools** opens snapshots, study settings, goals and stages.

An agent can read studies linked to its own conversation and add observations,
notes and checkpoints. Only you can record a decision. An agent cannot replace
a plan while a measurement is in progress or after the study ends.

## Switch between tasks

When bots are available, **All**, **Projects** and **Bots** filter the left sidebar.
The top row keeps **Home** and your open conversations together. With multiple
conversations open, use the arrows or **List open workspaces**. With focus on a
link in this row, use the arrow keys, Home or End to move and Enter to open.
Closing the active tab takes you to the next conversation, then the previous one
if there is no next conversation. Closing the last tab returns you to Home.

Use **+** to start a chat directly. Choose or add projects in the sidebar. Right-click a
tab or press Shift+F10 to pin, move or close tabs. Drag tabs to reorder them
within the pinned or unpinned group. Right-click Home to close all unpinned tabs.
**List open workspaces** also shows up to 16 recently closed tabs in this window.
Open conversation tabs, their order and pins survive a restart on this device.
Bot conversations stay in the bot list.

On Home, search by machine, project, question, metric, note or run ID. When
several projects have tasks, use the scope menu to narrow the results.
A result with a run ID opens that run. Right-click a study in Home or the
sidebar to go directly to its report, evidence or decisions.

New conversations start in **Chat**. When a design draft is available, open
the **Experiment design** tab to edit it. On wider screens, choose **Side by side**
in the tab bar to keep the conversation beside the draft. **Refine in chat**
returns to the conversation.

For results, open **Research board**. If the board fills the window, choose
**Split with chat** in its header to read the result beside the conversation.
**Files** and **Changes** share the same pane. Select its active button again
to hide it.

Reopening a study restores the reading position and the last selected run
when it is still available. Previously unsent interpretation notes stay on
the device and do not appear in the saved study history. Clearing the app's
local data also removes drafts and tab preferences.

## Continue existing research

On **Home**, choose **Research**, then **Continue existing research**. Select a
project or add the folder and reopen the dialog. Local folders work without GitHub.
Search by path and choose up to 24 supported text files, individually or by group.
The picker omits files that would contribute only a path, including source code,
PDFs and images. **Analyze records** reads the selected files on the project's
machine and leaves the originals in place.

- Use short lines like `Hypothesis: Faster lookup`, `Decision: Retest` or `latency=125ms`.
  Simple CSV and TSV tables, JSON and JSON Lines also work. Compare measurements
  with matching names and units. Check the source paths and conditions yourself.
  Selection order does not establish chronology.
- Analysis accepts files up to 512 KiB and extracts up to 80 findings per file.
  The picker filters hidden paths and some common names for secrets. Check the
  preview for sensitive content before saving or sharing.
- Expand **My notes** to add a note. Expand the report preview to check the
  full text, including suggested roles. Both sections start closed.
- **Save report** creates a Markdown file under `.ntpo/research/handovers/` in
  the selected project. Review Git tracking separately. Choose **Saved reports**
  in the file picker to reopen a report as plain text. Notes are saved locally
  for that project and file selection. Select the same files and analyze them
  again to resume. Saving the report clears the local note.
- **Draft AI review** prepares an editable excerpt on Home, up to 2,000 characters.
  It leaves an existing question intact. Review the excerpt before choosing
  **Send** to share it in chat. Suggested roles do not create bots or start tasks.

## Start a study on desktop or in a paired browser

Use the local desktop app with the bundled server, or a browser paired with a code.
Both require a direct person session with **Operate tasks** and read access. Generic
bearer tokens, delegated sessions and reusable development tokens cannot start studies.
Studies on an installation are shared across authorized direct person
sessions on that same environment (desktop and paired browsers), while revoked or expired
sessions are rejected.

**Create plan from design** prepares a proposal. Select a plan to review its
commands and measurements. Expand **Execution details** to check the working
directory, reservation and total limit, including CPU time for CPU budgets.
Choose **Approve run** to authorize execution. To revise the plan, choose
**Request changes**, describe the change and select **Send request**.
**More approval actions** offers **Hold** and **Decline**.

Switching tabs keeps your setup in this window. This device saves the question,
hypothesis, metric, workspace mode, sample count and budget. After restarting,
re-enter commands and check the target machines. **Clear setup draft** clears
your local draft. The latest AI suggestion, including its proposed commands,
is stored on the server for that conversation. Keep credentials out of these fields.

Check the workspace in the proposed design. **Isolated project copy** uses a
committed revision. **Project folder** runs commands in your original directory.
Use **SSH remote** with SSH targets or **Empty sandbox** for self-contained commands.

To pair a browser on this machine, follow these steps.

1. In the desktop app, open **Settings → Connections**. Under **Authorized clients**, choose **Create link**,
   keep **Operate tasks** checked (it is checked by default), and choose **Create link** in the dialog.
2. While **Network access** is off, the new **Pairing link** entry offers **Copy code** and expires
   after five minutes. Copy the code.
3. Open the address shown under **Version** on the same page (for example `http://127.0.0.1:3773/`)
   in a browser, paste the code into **Pairing token** and choose **Continue**.
4. Open the project's thread, choose **Research board**, and describe your question.

To pair a browser on another device, see
[Remote access](./remote-access.md#pair-over-a-lan-or-private-network).

## Monitor a run and choose the next experiment

By default, once an approved run starts on a machine, it continues after
you close the app. The machine must stay running. Reopen the study to check
its status and retrieve results. A pending plan still needs your approval.
In **More study tools → Study settings**, expand **CPU limit and usage** for
a CPU budget. Warnings about insufficient budget appear even when it is closed.

The research board shows the current step and completed sample count first.
Once both provisional means are available, the change from baseline appears
above the comparison. Use **Display measurements** to switch views.
**Request a custom AI view…** prepares a chat draft. Send it
to request a layout for this run. **Auto** can combine a summary, plot and table
using recorded values. A manual view takes priority until you return to **Auto**.

To stop a run, choose **Request stop**, check the machine and confirm the
request. Wait for the board to confirm that the run has stopped.

With two or more comparable completed runs, the latest result shows
**Run progression** first. Expand **Current comparison** to see the baseline
and experiment values for that run. With one comparable run, the comparison
is already visible.

Review the limitations and proposed next step. In **Next experiment**, choose
**View draft in chat** to prepare a request for options. Review and send
the request. When the assistant offers choices, select one to put it in an
editable reply. You can change your choice before sending. Selecting an option
does not approve or start a run.

## Review, branch and share

Select a report passage and choose **Ask AI** to prepare a question.
Review the draft before sending it. For inline comments,
expand **Report tools** if needed, choose **Markdown & comments**, select a
paragraph and choose **Add comment**. Use **Back to summary** to return.

- Expand **Study history** below the results to read saved entries and their
  sources, newest first. During approval or a run, find it in **More study
  tools → Study settings**. This read-only section appears only when there
  are records to show.
- Open **More study tools → Review & comments** to inspect **Observed evidence**
  or choose **Link this thread's latest run**. Expand a run's details for its
  timestamp, branch and commit. Failed runs show the failure summary directly.
- In **Study settings → Manage study**, **Draft an AI explanation request** prepares text in
  the conversation for you to review and send. You can also pin or archive
  the study here.
- In **Study settings → Manage study**, **Branch hypothesis** copies the editable setup.
  Explain why you changed it.
  The parent keeps its history. The new proposal requires separate approval.
  Reopen the parent or compare two studies from that project on Home. Check
  measurement conditions before comparing even if the metric and unit match.
- **Files & snapshots** previews a new Markdown file under
  `.ntpo/research/snapshots/`. Notes, citations and measurements can be sensitive.
  Check folder access and Git tracking. A copy can go to another project on the
  same machine. Restoring a snapshot opens the question, hypothesis, metric,
  workspace mode and sample count in a fresh draft. Set the commands and targets again. This file preserves the study
  record. Source files and running processes require separate backups.
- Open **More study tools → Study settings → Team** and choose a bot beside
  each role. Use **Role and sharing details** to change roles, the lead or
  sharing preferences. Choose **Save team** to save them in the project
  workspace. Choose journal excerpts separately for each
  request. Review the draft in the bot chat. The team setting does not modify
  bot memory, model configuration or tool access.

## Targets and repeated measurements

Select up to eight allowed targets including local. Use **Check** / **Check all SSH**
on SSH aliases to run a preflight probe verifying connectivity, latency, CPU cores,
RAM, Node.js and `git`, and feeding live capacity into placement policies. Review the
actual target and commands in the proposal.

In **Fleet → Devices & tasks**, the default **Active & pending** filter shows
running and queued experiments, blocked runs and decisions that need attention.
Choose **Open study** to return to the original project. Choose **All machines**
for idle devices, conversations and terminals, or **Finished runs** for history.
Both views offer **Workspace and output** when available. Use
**More device options → Connections** to manage connections. **Add device**
appears in that menu when supported.

**Samples per command** defaults to one. For 2 to 20 samples the runner executes the
command natively in a server-managed sample loop, recording each sample into
`samples.jsonl` (supporting both stdout `key=value` and `$NTPO_METRICS_FILE` JSON)
and computing sample mean and standard deviation. Choose repeatable commands.
A failed command stops the loop. The app leaves the result unassessed if any
repetition is missing or reports a different unit from the plan. A missing
output line in a repeated comparison also skips the follow-up command.
Budget checks apply to the whole step, so the step can exceed the reservation
before the next check.
A batch counts as one run. Further runs still require approval.

## Studies stay scoped to authorized sessions on your installation

A study, its budget and its reports are accessible to authorized direct person sessions
on the same ntpo installation (including your desktop app and paired browsers). If you
revoke a session under **Authorized clients** or a session expires, that session loses
access immediately.

## Plans and reports keep the language they were written in

A study defaults to the active system/client locale (falling back to English) and is saved
with the language selected when you created it. Its plan questions, plan options and report
text stay in that language. If you later switch **Language** under
**Settings → General → Display**, buttons, labels and status badges change, while saved
plan and report text is kept as originally written. To get a study's plans and reports in
another language, switch the app language first and then create a new study.

## What `cpu_ms` measures

`cpu_ms` is the CPU time, in milliseconds, that the study's declared commands used on the target:
user plus system time of the baseline, experiment and follow-up commands and of the child processes
they wait for, added up across all samples and steps. Preparing the workspace, recording progress
and collecting results do not count against the reservation.
If you stop a run during a repetition, completed repetitions still count.
The interrupted repetition can be missing from the total if its final reading was lost.

- It is not elapsed time. A command that keeps several cores busy uses more CPU time than wall time.
- It does not include GPU time, or processes a command leaves running in the background after it
  exits.
- The account never records more than a run's reservation. If a run measures more CPU time than it
  reserved, its **app budget limit** check fails and the report marks it
  **over reservation**.

## Currency budgets settle at the reserved amount

For `usd_micros` and `eur_micros` budgets, ntpo has no price information, so it does not convert a
run's work into an actual charge. When a run finishes or is stopped, the full amount it reserved is
recorded as spent, whatever the run did. A run cancelled before it started releases its reservation
and records nothing. Currency budgets do not stop a run partway through its steps.

## Budget limits are app accounting, not physical limits

The budget ceiling and each run's reservation are accounting that ntpo keeps for planning and
approval. They do not cap CPU, GPU, memory or spending on the target machine. For `cpu_ms` budgets,
ntpo checks the CPU time used before starting each step and skips the remaining steps once the
reservation is used up, but it does not stop a step that is already running. Budget text on the study
screen and in reports carries the label **App budget limit, not
physical enforcement**.

## The SSH coordinator needs Node.js on the SSH machine

Runs on an SSH target are plain shell scripts, so an SSH target does not need Node.js to run a
study. Only **SSH** under **Coordinator mode** uses it. When a run ends,
the SSH machine runs `node` to check the run, write the
report and open the next question while the app is closed. Use Node.js 18 or newer. ntpo looks for
`node` in `/usr/local/bin`, `/usr/bin` and `/bin`, then on the `PATH` of a non-interactive SSH
command, so a Node.js that only an interactive shell profile adds is not found. To check, run
`ssh <host> 'PATH=/usr/local/bin:/usr/bin:/bin:$PATH; node -v'` from the computer running ntpo.

Use **Check** in study setup to verify Node.js on the SSH host before starting a run.
Without a working `node`, the SSH machine still runs the commands, and the background
study monitor automatically reconciles the run (with disconnect backoff) once reachable,
running checks locally and marking the run "SSH coordinator verdict unusable, checked by
the app after reconnecting". The run folder on the SSH machine,
`~/.ntpo/research-runs/<run>/judge.err`, holds the shell error, for example `node: not found`.

## Earlier runs and reports are kept

ntpo keeps every run, report revision and decision. Each run adds a revision to
the study's report. On the latest result, open **Report tools** and choose
**Detailed review** to compare conditions and assess claims. Choose
**Start new review round** to begin another review. Select an earlier
**Review round** or use **Compare revisions** to see line-by-line changes
between two versions.

Open **More study tools → Study settings → Manage study** to start a new study. Earlier reports
remain available. ntpo keeps this history and the run folders under `research-runs`.

Use report search to query the most recent 30 reviewed revisions in a single server-side search.
Select a result to jump directly to its round and section or line. Search shows up to 50 matches.
The **Compare studies** card on Home lists setup changes, run counts, and computed metric deltas
across studies in a project. A manual chart or table choice is remembered on this device for that run.

In the sidebar, right-click a destination project and select **Organize in project** to link
existing chats, unsent drafts and reports started without a project on that host. This option appears when there
are eligible items. Clear a selection to remove its shortcut. Shortcuts are local to this device.
The original workspace, drafts, permissions and execution location remain unchanged.

Under **Settings → ntpo bot → Bot alerts**, use **Research alerts on this device**
to include study updates while ntpo is open. Allow system notifications first.
Research alerts start off. If you previously enabled some types, only those
remain eligible until you change your selection.

Each connected computer has two switches. For research, **When you need to act**
covers failed runs, approvals and questions. **When results are ready** covers
completed runs and results ready for review. Turn both off to silence that
computer. For other bot tasks, failures count as results, and the device's
research switch has no effect.

Results alone require a server that supports this combination. Older apps
read this combination as alerts off. Open a notification to return to the
task, or to Home for a group of updates.

In **Compare results**, the hypothesis history follows recorded branch reasons back through
the visible studies of the same project. Select an earlier hypothesis to compare it with the
tip of the branch. A gap is shown when an earlier record is missing. Two targets with the same
number can still be different if their SSH aliases or configuration paths changed.
