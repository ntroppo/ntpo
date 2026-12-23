/**
 * Without a terminal, sshd never hangs up a script whose client timed out, so it and its ntpo
 * helpers kept running. A watchdog in the same shell hangs it up after the client's deadline;
 * nohup and detached-PowerShell servers are outside its reach and keep running.
 */
const GRACE_SECONDS = 5;
const CHECK_SECONDS = 2;
// sshd starts the shell for a request the client sent before it gave up; this covers that delay.
const START_SLACK_SECONDS = 5;

const DEFAULT_SLEEP = "command -p sleep";
/** Shell bodies for a read tick: `now` sets ntpo_deadline_t in microseconds or fails; `read` waits up to $1 s, a decimal. */
export type ReadTick = { readonly now: string; readonly read: string };
// EPOCHREALTIME (bash 5) separates seconds from microseconds with the locale's decimal point.
export const READ_TICK: ReadTick = {
  now: [
    '        ntpo_deadline_t="${EPOCHREALTIME:-}"',
    '        case "$ntpo_deadline_t" in *[.,]*) ;; *) return 1 ;; esac',
    '        ntpo_deadline_t="${ntpo_deadline_t%[.,]*}${ntpo_deadline_t#*[.,]}"',
    '        case "$ntpo_deadline_t" in *[!0123456789]*) return 1 ;; esac',
  ].join("\n"),
  read: '          read -t "$1" -u 9 ntpo_deadline_line',
};

/** `sh [-l] -s [-- args]`: the script arrives on stdin. Uploads (`sh -c`) stream data instead. */
export function isRemoteShellScript(args: ReadonlyArray<string> | undefined) {
  if (args === undefined || args[0] !== "sh") return false;
  const shellArgs = args[1] === "-ec" && args[4] === "sh" ? args.slice(4) : args;
  const options = shellArgs.slice(
    1,
    shellArgs.includes("--") ? shellArgs.indexOf("--") : undefined,
  );
  return options.includes("-s") && options.every((option) => option === "-s" || option === "-l");
}

/**
 * How long after the client's timeout a script it gave up on can still run: it may have started
 * as late as that timeout, and its watchdog allows the whole timeout again. A retry that waits this
 * long rarely meets that script's replacement lock; the lock's own contention and dead-owner
 * recovery stay what makes overlap safe.
 */
export function remoteDeadlineSettleMs(timeoutMs: number) {
  return (Math.ceil(timeoutMs / 1000) + GRACE_SECONDS + CHECK_SECONDS + START_SLACK_SECONDS) * 1000;
}

/**
 * A watchdog in the script's job hangs up only its own process group and signals no listed PID.
 * No deadline cleanup happens without group isolation or when a probe cannot read the job's IDs;
 * a native Git Bash child that ignores the hang-up keeps its script running until it ends. The
 * outer shell, which the script's locks record as owner, outlives the script's own cleanup.
 */
export function withRemoteDeadline(
  script: string,
  timeoutMs: number,
  // `command -p` bypasses PATH, so a script's own sleep shim cannot speed up the deadline.
  sleep = DEFAULT_SLEEP,
  // Tests point this at a missing file to take /proc away.
  selfStat = "/proc/self/stat",
  // A caller that brings its own sleep tick keeps it unless it brings read-tick hooks too.
  ticks: ReadTick | undefined = sleep === DEFAULT_SLEEP ? READ_TICK : undefined,
) {
  const seconds = Math.ceil(timeoutMs / 1000) + GRACE_SECONDS;
  return `trap 'ntpo_deadline_hup=1' HUP
ntpo_deadline_hup=
# bash gives the job its own process group; dash without a terminal cannot, and keeps this shell's.
# With a controlling terminal job control would wait to own it, so it stays off there.
if ! { true </dev/tty; } 2>/dev/null; then set -m 2>/dev/null || :; fi
(
  trap 'ntpo_deadline_hup=1' HUP
  set +m 2>/dev/null || :
  # Sets ntpo_deadline_ppid and ntpo_deadline_pgid for the calling process, or fails.
  ntpo_deadline_ids() {
    ntpo_deadline_ppid=; ntpo_deadline_pgid=
    if [ -r '${selfStat}' ] && IFS= read -r ntpo_deadline_stat <'${selfStat}'; then
      set -f; set -- \${ntpo_deadline_stat##*) }; set +f
    else
      [ -n "\${ntpo_deadline_me:-}" ] || ntpo_deadline_me="$(exec sh -c 'echo "$PPID"' 2>/dev/null)"
      set -f; set -- - $(ps -o ppid=,pgid= -p "$ntpo_deadline_me" 2>/dev/null); set +f
    fi
    case "\${2:-}:\${3:-}" in *[!0123456789:]*|:*|*:) return 1 ;; esac
    ntpo_deadline_ppid="$2"; ntpo_deadline_pgid="$3"
  }
  # A child's probe names this shell and its process group. When it cannot, no watchdog starts and
  # the script runs without deadline cleanup.
  ntpo_deadline_watchdog=
  if ntpo_deadline_probe="$(ntpo_deadline_ids && echo "$ntpo_deadline_ppid $ntpo_deadline_pgid")"; then
    ntpo_deadline_job="\${ntpo_deadline_probe% *}"; ntpo_deadline_group="\${ntpo_deadline_probe#* }"
    (
      trap '' HUP
      # During setup TERM only records itself, so a directory mkdir made is recorded before anything
      # acts on TERM, which happens right after setup. Later, leaving from the trap stops the watchdog
      # even when TERM lands just before a wait begins. A sleep tick ends by itself: a shell may already
      # have reaped it, so its PID could name another process.
      ntpo_deadline_stop=
      trap 'ntpo_deadline_stop=1' TERM
      ntpo_deadline_me=; ntpo_deadline_dir=
      # Removes the FIFO's name and then the empty tick directory, which is recorded only once mkdir
      # made it, so a name that was already taken is never touched. rm -d is one process where rm has it.
      ntpo_deadline_drop() {
        [ -z "$ntpo_deadline_dir" ] || rm -f -d "$ntpo_deadline_dir/tick" "$ntpo_deadline_dir" 2>/dev/null ||
          { rm -f "$ntpo_deadline_dir/tick"; rmdir "$ntpo_deadline_dir"; } 2>/dev/null
        ntpo_deadline_dir=
      }
      # The job's shell signals this PID, so only a parent seen to have changed ends the watchdog;
      # one it cannot see counts as alive.
      ntpo_deadline_alive() { ! ntpo_deadline_ids || [ "$ntpo_deadline_ppid" = "$ntpo_deadline_job" ]; }
      # Sets ntpo_deadline_t to a time in microseconds, or fails.
      ntpo_deadline_now() {
${ticks?.now ?? "        return 1"}
      }
      # Windows OpenSSH keeps a channel open while a sleep tick outlives a stopped watchdog, so bash
      # reads, until a deadline taken from the clock, on a private FIFO that nothing writes. Other
      # shells, and any failed step, sleep and count each step.
      ntpo_deadline_tick=sleep
      ntpo_deadline_left=${seconds * 1_000_000}
      if [ -n "\${BASH_VERSION:-}" ] && ntpo_deadline_now; then
        ntpo_deadline_end=$((ntpo_deadline_t + ntpo_deadline_left))
        # Git Bash's mkdir -m makes the directory and then fails to set its mode, so chmod sets it.
        for ntpo_deadline_try in 1 2 3; do
          ntpo_deadline_name="\${TMPDIR:-/tmp}/ntpo-deadline.$$.$RANDOM$RANDOM"
          if mkdir "$ntpo_deadline_name" 2>/dev/null; then ntpo_deadline_dir="$ntpo_deadline_name"; break; fi
        done
        if [ -n "$ntpo_deadline_dir" ] && chmod 700 "$ntpo_deadline_dir" 2>/dev/null &&
          mkfifo "$ntpo_deadline_dir/tick" 2>/dev/null &&
          { command exec 9<>"$ntpo_deadline_dir/tick"; } 2>/dev/null; then ntpo_deadline_tick=read; fi
        ntpo_deadline_drop
      fi
      trap 'ntpo_deadline_drop; exit 0' TERM
      [ -z "$ntpo_deadline_stop" ] || { ntpo_deadline_drop; exit 0; }
      ntpo_deadline_read() {
${ticks?.read ?? "        return 1"}
      }
      # Sleeps $1 whole seconds or reads up to \${2:-$1}. A read that ends any way but its timeout or a
      # signal leaves the FIFO for sleep.
      ntpo_deadline_wait() {
        if [ "$ntpo_deadline_tick" = read ]; then
          ntpo_deadline_read "\${2:-$1}"
          [ "$?" -gt 128 ] && return 0
          ntpo_deadline_tick=sleep; exec 9<&-
        fi
        ${sleep} "$1" & wait $!
      }
      while :; do
        ntpo_deadline_part=
        if [ "$ntpo_deadline_tick" = read ]; then
          if ntpo_deadline_now; then ntpo_deadline_left=$((ntpo_deadline_end - ntpo_deadline_t))
          else ntpo_deadline_tick=sleep; exec 9<&-; fi
        fi
        [ "$ntpo_deadline_left" -gt 0 ] || break
        ntpo_deadline_step=$(( (ntpo_deadline_left + 999999) / 1000000 ))
        [ "$ntpo_deadline_step" -le ${CHECK_SECONDS} ] || ntpo_deadline_step=${CHECK_SECONDS}
        if [ "$ntpo_deadline_tick" = read ] && [ "$ntpo_deadline_left" -lt ${CHECK_SECONDS * 1_000_000} ]; then
          printf -v ntpo_deadline_part '%d.%06d' $((ntpo_deadline_left / 1000000)) $((ntpo_deadline_left % 1000000))
        fi
        ntpo_deadline_wait "$ntpo_deadline_step" "$ntpo_deadline_part"
        ntpo_deadline_alive || exit 0
        [ "$ntpo_deadline_tick" = read ] ||
          ntpo_deadline_left=$((ntpo_deadline_left - ntpo_deadline_step * 1000000))
      done
      # Only a group that is this run's alone: the job's own, or the session shell's when it leads
      # its group, as under sshd. Inside another caller's group nothing is hung up.
      if [ "$ntpo_deadline_group" = "$ntpo_deadline_job" ] || [ "$ntpo_deadline_group" = "$$" ]; then
        kill -HUP 0
      fi
      while :; do ntpo_deadline_wait ${CHECK_SECONDS}; ntpo_deadline_alive || exit 0; done
    ) >/dev/null 2>&1 </dev/null &
    ntpo_deadline_watchdog=$!
  fi
  (
  trap - HUP
${script}
  )
  ntpo_deadline_status=$?
  if [ -n "$ntpo_deadline_watchdog" ]; then
    kill -TERM "$ntpo_deadline_watchdog" 2>/dev/null
    # Only the watchdog's one hang-up can cut this wait short. A shell answers a finished child's
    # status again, even one a signal ended, so waiting while it exceeds 128 would spin.
    ntpo_deadline_hup=
    wait "$ntpo_deadline_watchdog" 2>/dev/null
    [ -z "$ntpo_deadline_hup" ] || wait "$ntpo_deadline_watchdog" 2>/dev/null
  fi
  exit "$ntpo_deadline_status"
) </dev/null &
ntpo_deadline_job=$!
set +m 2>/dev/null || :
ntpo_deadline_status=
while :; do
  wait "$ntpo_deadline_job"; ntpo_deadline_last=$?
  # A job reaped by an earlier wait answers 127; its status is the one already kept.
  [ -z "$ntpo_deadline_status" ] || [ "$ntpo_deadline_last" != 127 ] || break
  ntpo_deadline_status="$ntpo_deadline_last"
  # A hang-up of this shell cuts the wait short while the job still runs its cleanup.
  [ -n "$ntpo_deadline_hup" ] || break
  ntpo_deadline_hup=
done
exit "$ntpo_deadline_status"
`;
}
