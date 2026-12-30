# Notes

Notes are markdown documents kept on the ntpo server you connect to (your hub). People and agents edit the same files, and a note can start work in a thread and follow it until it is done. Notes are disabled by default. The Notes route redirects to the home page, and Notes entries in the rail and command palette and the thread notes button are hidden. The instructions below apply when Notes is enabled. This checkout does not include a mobile app.

## Enable Notes for development or a demo

From the repository root, start development with:

```sh
NTPO_FEATURE_NOTES=1 pnpm run dev
```

This enables only Notes. Pull requests remain disabled. Use `NTPO_FEATURE_NOTES=0` to disable Notes explicitly, or unset the variable to restore its default. You can also enable Notes in **Settings → Beta**. Usage is always available.

The Node server and CLI read these variables from their process environment. Vite reads the same variables when it starts or builds the web client, including the desktop web client. Restart development after a change. For a built client, rebuild it with the override and pass the same override when starting its server or CLI; changing only the server environment does not change an existing web bundle.

Each feature has its own variable:

| Feature          | Environment variable             | Default |
| ---------------- | -------------------------------- | ------- |
| Computer use     | `NTPO_FEATURE_COMPUTER_USE`      | Off     |
| SnapShot         | `NTPO_FEATURE_SNAP_SHOT`         | Off     |
| Bot channels     | `NTPO_FEATURE_BOT_CHANNELS`      | Off     |
| In-app bot       | `NTPO_FEATURE_IN_APP_BOT`        | Off     |
| Fleet monitoring | `NTPO_FEATURE_FLEET_MONITORING`  | On      |
| Release updates  | `NTPO_FEATURE_RELEASE_UPDATES`   | Off     |
| Pull requests    | `NTPO_FEATURE_PULL_REQUESTS`     | Off     |
| Notes            | `NTPO_FEATURE_NOTES`             | Off     |
| Simulators       | `NTPO_FEATURE_DEVICE_SIMULATORS` | Off     |
| Diagnostics      | `NTPO_FEATURE_DIAGNOSTICS`       | Off     |
| Advanced memory  | `NTPO_FEATURE_ADVANCED_MEMORY`   | Off     |
| Phone pairing    | `NTPO_FEATURE_PHONE_PAIRING`     | Off     |
| Hub settings     | `NTPO_FEATURE_HUB_SETTINGS`      | Off     |
| Defender notice  | `NTPO_FEATURE_DEFENDER_NOTICE`   | Off     |

`1` and `true` enable a feature. `0` and `false` disable it. Values ignore case and surrounding spaces. An absent variable uses the default. Any other value, including an empty value, disables that feature and writes a warning naming the variable. Repeated reads of the same invalid value do not repeat the warning. There is no switch that enables all features.

When enabled, open **Notes** from the rail or command palette. If it is hidden from the rail, use **+** at the bottom of the rail.

## Writing and finding notes

Press **⌘N** (**Ctrl+N** on Windows and Linux) on the Notes page, choose **New note**, or run **New note** from the command palette. The note opens ready to type. Its first heading becomes the title, or its first line when it has no heading. New notes are saved as `Untitled.md`; choose **Rename or move** from the note's **⋯** menu to give the file a name or put it in a folder.

The list shows pinned notes first, then everything else with the most recently changed on top. Press **/** to search titles, folders, and the opening text of each note, use the arrow keys to move through the list, and press **Enter** to start typing in the selected note. **Esc** in a note returns to the list. Pin a note with the pin button next to its status; pins are kept in the file, so they show on every device.

On web and desktop, hide the list to give the note the full width with the panel button next to **Notes** at the top of the page, **⌘\\** (**Ctrl+\\** on Windows and Linux), or **Hide notes list** in the command palette. ntpo remembers the choice in that browser or app. **/** brings the list back to search.

## Where notes live

Each note is a `.md` file in the `notes` folder of the server's data directory: `~/.ntpo/notes` for `ntpo serve` and SSH hosts, and `~/.ntpo/desktop/notes` for the desktop app. A note sits at the top of the folder or inside one folder; a folder is a project, and notes do not nest deeper than that. You can edit the files with any editor or from a terminal, and open clients show the change within a second or two.

The top of each file holds a small header that ntpo keeps up to date:

```yaml
---
status: idea # idea, doing or done
threads: [...] # threads started from this note
related: [...] # threads linked to the note
pinned: true # only while the note is pinned
updatedBy: user # user or agent
---
```

ntpo writes this header back on every save, so a note that had none gains one, and its keys may be reordered. The note's text below the header, including a byte order mark at the start of the file, is kept as you wrote it.

The notes folder is a git repository. ntpo commits every change a couple of seconds after it lands, including edits made outside ntpo, so you can see who changed what and restore an older version with ordinary git commands.

## Editing

On web and desktop, notes open in a rich editor with headings, lists, checklists, quotes, and code blocks, and save as you type. Markdown that the editor cannot show exactly, such as HTML or tables, stays as an editable source block so it is never rewritten.

On mobile, a note shows formatted text, and the line you are typing on shows its markdown. Tap a checkbox to tick it, or tap into the text to write; the bar above the keyboard adds bold, italic, headings, lists, and checklists, and its code button shows the whole note as markdown. Edits stay on the phone until you choose **Save on phone**; a ticked checkbox saves at once. Tables stay as markdown text. A note that mixes Windows and Unix line endings opens as markdown source instead, so its line endings are kept exactly; use **Edit markdown** to change it.

To delete a note, choose **Delete…** from its **⋯** menu on web and desktop, or **Delete note** on mobile. Deleting needs a connection to the hub, and a phone holding unsent edits for the note must sync or discard them first. If the note changed since you opened it, ntpo keeps it and shows the current version so you can decide again.

## Images, files, and links

On web and desktop, paste or drop files into a note, or use the paperclip button in the toolbar. Each file is uploaded to the hub and saved in the `.attachments` folder inside the notes folder, and the note gets ordinary markdown for it: images, videos, and audio as `![name](/.attachments/…)`, which show in the note, and other files as `[name](/.attachments/…)`, which show as a chip you can download. Files can be up to 50 MB. A reference that starts with `/` points at the notes folder, so it keeps working when you move the note into another folder. Removing a file from the note leaves it in `.attachments` and in the notes history.

A line that holds only a web link shows as a card. YouTube, Vimeo, and Loom links play in the note; paste one on an empty line to add a player. Some videos refuse to play inside the desktop app, so each player also links to the original page. ntpo does not fetch titles or previews of other sites.

On mobile, images in a note show in place. Videos, audio, and other attached files show as links; tapping one downloads it and opens it on the phone. Adding files from the phone is not available yet.

## When someone else changed the note

Every save names the version it started from. If the note's text or status changed in the meantime, ntpo does not overwrite it; a pin or link made elsewhere only changes the header, so your edit carries on. You see **This note changed** with both versions and the lines that differ. Choose **Use theirs** to take the current file and drop your draft, or **Keep mine** to save your version over it. If it changes again before you decide, ntpo asks again.

Agents follow the same rule: an agent whose write is refused reads the note again and reapplies its change.

## Writing on your phone without a connection

Edits you make on mobile while the hub is unreachable are kept on the phone, even if you close the app. The note shows that it is saved on this phone, and ntpo sends the changes when it reconnects. If the note changed on the hub in the meantime, the note asks you to compare versions before anything is overwritten.

## Start work from a note

Choose **Start work** (web, desktop) or **Start work from this note** (mobile), then pick where it runs: one of this hub's projects, or a project on a machine the hub reaches over SSH or as a linked host. You can pick a model and whether the work runs in the project folder or a new worktree. The thread receives the note's text, the note moves to **doing**, and the thread appears under **Linked threads**.

When the thread finishes and its agent reports success, the note moves to **done** by itself. A failed, blocked, or cancelled run leaves the note in **doing** and shows the result next to the thread, so you can start again.

If the machine is offline, nothing starts and the note says the host is unavailable; try again once it is back. If starting work on another machine loses its answer, ntpo does not start a second copy on its own. Check that machine's threads, then choose **Start again** if nothing started.

## Link notes to a thread

On web and desktop, the notes button in a thread's header shows how many notes are linked to the thread. Open it to jump to a note, link an existing note, unlink one, or create **New note for this thread**, which goes in the folder named after the thread's project when that name works as a folder. A linked thread appears under **Threads** in the note. Linking never changes the note's status; only threads started with **Start work** do. The button appears on threads that run on your hub, where the notes live.

## For agents

Agents call the `note.list`, `note.read`, `note.write`, `note.update`, `note.move`, and `note.delete` paths through `ntpo_call`. A write, move, or delete needs the revision from the last read; a refused one means the note changed, so the agent reads it again and decides again. `note.update` pins a note or links a thread without touching its text.
