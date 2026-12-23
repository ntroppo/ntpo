// Each step is a single, reviewable command covered by the normal proposal digest.
// The study runner already requires POSIX sh and awk. Never interpolate the source as syntax.
const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
const prefix = "ntpo_samples=";
function measurementCount(command: string) {
  const match = /^ntpo_samples=(2|3|5|10); /.exec(command);
  return match ? Number(match[1]) : 1;
}
export function repeatMeasurement(command: string, metric: string, count: number) {
  const original = command.trim();
  if (count === 1 || !original) return original;
  if (
    ![2, 3, 5, 10].includes(count) ||
    !/^[a-zA-Z0-9_.-]{1,120}$/.test(metric) ||
    original.startsWith(prefix)
  )
    return null;
  const read =
    'BEGIN{ok=0} {sub(/^[[:space:]]+/,"");sub(/[[:space:]]+$/,"");n=split($0,a,/[[:space:]]*[=:][[:space:]]*/);if(n==2&&(a[1]=="metric"||a[1]==key)&&a[2]~/^-?[0-9]+([.][0-9]+)?([eE][+-]?[0-9]+)?$/){v=a[2];ok=1}} END{if(!ok)exit 1;print v}';
  const avg = '{s+=$1} END{if(NR!=n)exit 1;printf "metric=%.15g\\n",s/n}';
  const program = [
    prefix + count,
    "ntpo_i=0",
    'ntpo_values=""',
    'while [ "$ntpo_i" -lt "$ntpo_samples" ]',
    "do ntpo_out=$(sh -c " + quote(original) + ") || exit 1",
    'ntpo_value=$(printf "%s\\n" "$ntpo_out" | LC_ALL=C awk -v key=' +
      quote(metric) +
      " " +
      quote(read) +
      ") || exit 1",
    "ntpo_i=$((ntpo_i+1))",
    'printf "sample[%s]=%s\\n" "$ntpo_i" "$ntpo_value"',
    'ntpo_values="$ntpo_values $ntpo_value"',
    "done",
    'printf "%s\\n" $ntpo_values | LC_ALL=C awk -v n="$ntpo_samples" ' + quote(avg),
  ].join("; ");
  return program.length <= 2000 ? program : null;
}

export function originalCommands(study: {
  baselineCommand: string;
  experimentCommand: string;
  followUpCommand: string | null;
  metric: string;
  samples?: number | undefined;
}) {
  const count = measurementCount(study.baselineCommand);
  const commands = [study.baselineCommand, study.experimentCommand, study.followUpCommand ?? ""];
  const start = "do ntpo_out=$(sh -c '";
  const end = "') || exit 1; ntpo_value=";
  const unpack = (s: string) =>
    s.slice(s.indexOf(start) + start.length, s.lastIndexOf(end)).replaceAll("'\\''", "'");
  const restored = commands.map(unpack);
  const valid =
    count > 1 &&
    restored.every((cmd, i) => repeatMeasurement(cmd, study.metric, count) === commands[i]);
  const [baselineCommand = "", experimentCommand = "", followUpCommand = ""] = valid
    ? restored
    : commands;
  return {
    samples: valid ? String(count) : String(study.samples ?? 1),
    baselineCommand,
    experimentCommand,
    followUpCommand,
  };
}
