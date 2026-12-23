// The renderer can only choose an action. Commands are typed in the remote terminal.
export const newTask = `
if command -v tmux >/dev/null; then
  exec tmux new-session -s "ntpo-$(date +%Y%m%d-%H%M%S)-$$"
fi
command -v nohup >/dev/null || { echo 'nohup unavailable'; exit 44; }
printf '%s\\n' 'Background task | Runs from your home directory. Output is saved in ~/.local/state/ntpo/jobs.' 'Enter one shell command. Leave blank to cancel.'
printf '> '
IFS= read -r command || exit 1
test -n "$command" || exit 0
umask 077
cd "$HOME" || exit 1
base="$HOME/.local/state/ntpo/jobs"
mkdir -p "$base" || exit 1
dir=$(mktemp -d "$base/job-$(date +%Y%m%d-%H%M%S)-XXXXXXXX") || exit 1
nohup sh -c '
  echo "$$" > "$1/pid"
  sh -c "$2"
  echo "$?" > "$1/exit"
' ntpo "$dir" "$command" </dev/null >"$dir/output" 2>&1 &
printf 'Task %s (PID %s)\\nOutput: %s/output\\nPress Enter to close.\\n' "$(basename "$dir")" "$!" "$dir"
read -r answer
`;

export const jobPattern = /^job-[0-9]{8}-[0-9]{6}-[A-Za-z0-9]{8}$/u;
export const listTasks = `
for dir in "$HOME"/.local/state/ntpo/jobs/job-*; do
  test -d "$dir" && test ! -L "$dir" || continue
  state=unknown
  if test -f "$dir/exit" && test ! -L "$dir/exit" && read -r result < "$dir/exit"; then
    if test "$result" = 0; then state=done; else state=failed; fi
  elif test -f "$dir/pid" && test ! -L "$dir/pid" && read -r pid < "$dir/pid"; then
    case "$pid" in ''|*[!0-9]*) ;; *) if kill -0 "$pid" 2>/dev/null; then state=running; fi ;; esac
  fi
  printf 'ntpo-job|%s|%s\\n' "\${dir##*/}" "$state"
done
if ! command -v tmux >/dev/null; then echo ntpo-no-tmux; exit 0; fi
`;

export function taskOutput(key: string) {
  if (!jobPattern.test(key)) return null;
  return (
    'dir="$HOME/.local/state/ntpo/jobs/' +
    key +
    '"; test ! -L "$dir" && test -f "$dir/output" && test ! -L "$dir/output" || exit 45; tail -c 120000 "$dir/output"'
  );
}
