# Terminal runtime

The environment server owns PTYs, session lifetime, and retained output. Every
client, including the desktop renderer, attaches through the environment connection.
This lets clients reconnect or share a running session. Renderer choices stay local
to each client and do not change terminal contracts.

## Detached PTY host

On POSIX hosts (Linux and macOS), [`DetachedPtyAdapter`](../../apps/server/src/terminal/DetachedPtyAdapter.ts)
runs a single shared [`DetachedPtyHost`](../../apps/server/src/terminal/DetachedPtyHost.ts)
daemon per `ntpo` home over a private Unix domain socket (`0o700` directory, `0o600` socket
and `host.json` with a 32-byte per-host token). This isolates native `node-pty` failures
from the main server and lets terminal sessions survive server restarts and updates:

- When the server stops for a restart (`stopKind === "restart"`), `TerminalManager` flushes
  persisted history and detaches from the host instead of killing running PTYs.
- Output emitted while no server is attached is buffered in the host's bounded UTF-8 ring
  buffer (512 KiB per session), and exited PTYs retain their exit code, signal, and buffered
  tail for 10 minutes.
- When the restarted server reopens `(threadId, terminalId)` in the same `cwd`, it reattaches
  to the live PTY via [`tryReattachDetachedSession`](../../apps/server/src/terminal/terminalDetachedReattach.ts)
  and replays buffered output through the history sanitizer before resuming live streaming.
- Explicit quit (`stopKind === "quit"`) terminates managed PTYs and shuts down the host. Set
  `NTPO_DETACHED_PTY=off` to fall back to in-process `node-pty` (also used on Windows).

## Output and retention

[Terminal history](../../apps/server/src/terminal/Manager.ts) is incremental.
PTY callbacks append new chunks; live events carry only those chunks. Materializing
or copying full scrollback on every callback makes output cost grow with retained
history, so snapshots and coalesced persistence are the materialization boundaries.
Persistence queues the mutable history buffer and reads its latest value when the
write runs. Clear, restart, and close must drain writes before completing their
lifecycle boundary.

Server history is capped at 5,000 lines and 8 MiB of UTF-8 text per terminal, so a
long unterminated line cannot bypass retention. Eviction removes the oldest output
without splitting Unicode code points; live output is not truncated. Release
discarded chunk references immediately, even if array compaction happens later.
Client buffers have a separate 512 KiB cap. Measure throughput with full scrollback
when changing this path.

Restoration must read only the bounded tail of current or legacy history files,
skip any incomplete UTF-8 prefix, and apply the line limit. Close the read handle
before rewriting the capped file. Reading whole old logs would defeat the memory
bound during startup.

## Renderer ownership

Android and web use the same `libghostty-vt` C ABI for terminal behavior. Platform
adapters own drawing and input integration, and React stays out of terminal frames.
The web adapter shares one WebAssembly instance per browser tab while each terminal
owns and frees its own handles. The canonical upstream pin is
[`native/libghostty-vt/VERSION`](../../native/libghostty-vt/VERSION); both native and
web artifacts must be rebuilt when it changes. Web embeds the revision in its build
info so the ABI check can detect drift without a second pin.

Restoring scrollback must not send terminal replies to the current shell. Historical
device queries can otherwise provoke fresh replies that appear as junk at the
prompt. The server strips query/response traffic from retained history, and the
[web renderer](../../apps/web/src/terminal/ghostty/core.ts) detaches its PTY writer
during replay. Preserve both protections when changing retention or renderer code.
