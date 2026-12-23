export interface ChainStep {
  readonly index: 1 | 2 | 3;
  readonly command: string;
}

export type ChainWorkspaceMode = "worktree" | "project_cwd" | "sandbox" | "ssh_remote";

export interface ChainSpec {
  readonly runId: string;
  readonly root: ChainRoot;
  readonly steps: ReadonlyArray<ChainStep>;
  readonly limit: number;
  readonly metricKey: string;
  readonly workspaceMode?: ChainWorkspaceMode | undefined;
  readonly workDir?: string | undefined;
  readonly samples?: number | undefined;
  readonly judge?: { readonly program: string; readonly input: string } | undefined;
}

export type ChainRoot =
  | { readonly kind: "absolute"; readonly path: string }
  | { readonly kind: "home"; readonly relative: string };

export interface ChainStepState {
  readonly code: number | null;
  readonly wallMs: number | null;
  readonly cpuMs: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly metricsJson?: string | null;
  readonly metricLines?: string | null;
  readonly samplesJsonl?: string | null;
  readonly started: boolean;
}

export interface ChainStatus {
  readonly progress?: {
    currentStep: 1 | 2 | 3;
    completedSamples: number;
    totalSamples: number;
    stepStartedAt: number;
    stepElapsedMs?: number;
  };
  readonly present: boolean;
  readonly alive: boolean;
  readonly done: boolean;
  readonly cancelled: boolean;
  readonly overrunAt: number | null;
  readonly followUpSkipped: string | null;
  /** Uncommitted entries in the source repo when a worktree snapshot of HEAD was taken. */
  readonly sourceDirty?: number;
  readonly boot: string | null;
  readonly judged: boolean;
  readonly verdict: string | null;
  readonly steps: Readonly<Record<1 | 2 | 3, ChainStepState | null>>;
}

const RUN_ID = /^[A-Za-z0-9_-]{1,96}$/u;
const SAFE_RELATIVE = /^[A-Za-z0-9._/-]{1,200}$/u;

export const shellQuote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";

export const metricKeyFor = (metric: string) =>
  /^[A-Za-z0-9_.-]{1,64}$/u.test(metric) ? metric : "metric";

const escapeRegex = (value: string) => value.replace(/[.\\^$*+?()[\]{}|-]/gu, "\\$&");

const DRIVE_PATH = /^[A-Za-z]:[\\/]/u;

export const isStudyDirectory = (path: string, windows: boolean) =>
  (windows ? DRIVE_PATH.test(path) : path.startsWith("/")) &&
  !path.includes("\n") &&
  !path.includes("\r") &&
  !path.includes("\0");

// Git Bash and native Windows programs both accept drive paths with forward slashes.
// A backslash in a POSIX filename, on the other hand, is part of the name.
const quotedAbsolutePath = (path: string) => {
  const drive = DRIVE_PATH.test(path);
  if (!isStudyDirectory(path, drive)) throw new Error("Run directory must be an absolute path.");
  return shellQuote(drive ? path.replaceAll("\\", "/") : path);
};

const rootExpression = (root: ChainRoot) => {
  if (root.kind === "absolute") return quotedAbsolutePath(root.path);
  if (!SAFE_RELATIVE.test(root.relative) || root.relative.split("/").includes(".."))
    throw new Error("Run root must be a plain relative path.");
  return '"$HOME"/' + shellQuote(root.relative);
};

const prelude = (spec: Pick<ChainSpec, "runId" | "root">) => {
  if (!RUN_ID.test(spec.runId)) throw new Error("Invalid run id.");
  return [
    "set -u",
    "umask 077",
    'PATH=/usr/local/bin:/usr/bin:/bin:"${PATH:-}"',
    "export PATH",
    "R=" + rootExpression(spec.root),
    'W="$R"/' + shellQuote(spec.runId),
  ];
};

const heredoc = (file: string, body: string, tag: string) => {
  if (body.split("\n").includes(tag)) throw new Error("Command collides with the file marker.");
  return ["cat > " + file + " <<'" + tag + "'", body, tag];
};

// Each 'times' writes two lines. The second is cumulative child CPU. Record
// a pair per sample so Git, progress updates and metric collection are free.
const commandCpuMs = [
  "LC_ALL=C awk '",
  "  NR % 2 == 0 {",
  '    gsub(/,/, ".")',
  "    split($1, user, /[ms]/); split($2, sys, /[ms]/)",
  "    seconds = (user[1]+sys[1])*60 + user[2]+sys[2]",
  "    if (NR % 4 == 2) start = seconds",
  "    else if (seconds > start) total += seconds - start",
  "  }",
  '  END { printf "%.0f", total*1000 }',
  '\' "$W/t"',
].join("\n");

const nowMsFn = [
  "now_ms() {",
  "  ms=$(date +%s%3N 2>/dev/null || true)",
  '  case "$ms" in',
  '    ""|*[!0-9]*)',
  "      if command -v perl >/dev/null 2>&1; then",
  "        perl -MTime::HiRes=time -e 'printf \"%.0f\", time()*1000'",
  "      elif command -v python3 >/dev/null 2>&1; then",
  "        python3 -c 'import time; print(int(time.time()*1000), end=\"\")'",
  "      else",
  "        printf '%s000' \"$(date +%s)\"",
  "      fi",
  "      ;;",
  "    *) printf '%s' \"$ms\" ;;",
  "  esac",
  "}",
];

const metricLinePattern = (metricKey: string) =>
  "^[[:space:]]*(NTPO_METRICS_JSON:|(metric|" +
  escapeRegex(metricKey) +
  ")[[:space:]]*[=:][[:space:]]*-?[0-9])";

const chainBody = (
  metricKey: string,
  workspaceMode: ChainWorkspaceMode,
  workDir: string | undefined,
  samples: number,
) => {
  const safeSamples = Math.max(1, Math.min(20, Math.floor(samples)));
  const useSandboxHome = workspaceMode === "sandbox";
  // Never substitute the source directory when the user approved an isolated worktree.
  const cdLines =
    workspaceMode === "worktree"
      ? workDir
        ? [
            "SRC=" + quotedAbsolutePath(workDir),
            'git -C "$SRC" rev-parse --is-inside-work-tree >/dev/null 2>&1 || return 1',
            'rmdir "$W/work" || return 1',
            // Non-blocking: the run measures HEAD, so record what the snapshot leaves out.
            'dirty=$(git -C "$SRC" status --porcelain 2>/dev/null | wc -l | tr -d " ")',
            'case "$dirty" in ""|0|*[!0-9]*) ;; *) echo "$dirty" > "$W/source-dirty" ;; esac',
            'git -C "$SRC" worktree add --detach "$W/work" HEAD >/dev/null 2>&1 || return 1',
            'echo "1" > "$W/is_worktree"',
            'cd "$W/work"',
          ]
        : ["return 1"]
      : workspaceMode === "project_cwd"
        ? workDir
          ? ["cd " + quotedAbsolutePath(workDir)]
          : ["return 1"]
        : ['cd "$W/work"'];
  const cleanupWorktree =
    workspaceMode === "worktree" && workDir
      ? [
          'if [ -f "$W/is_worktree" ] && command -v git >/dev/null 2>&1; then',
          // Windows keeps a process's current directory open until it leaves.
          '  cd "$W" && git -C ' +
            quotedAbsolutePath(workDir) +
            ' worktree remove --force "$W/work" >/dev/null 2>&1 || true',
          "fi",
        ]
      : [];
  const runStepCmd = useSandboxHome
    ? 'HOME="$W/work" NTPO_RUN_DIR="$W" NTPO_STEP="$n" NTPO_METRICS_FILE="$MFILE" sh "$W/step-$n.sh"'
    : 'NTPO_RUN_DIR="$W" NTPO_STEP="$n" NTPO_METRICS_FILE="$MFILE" sh "$W/step-$n.sh"';
  return [
    'W="$1"',
    ...nowMsFn,
    ...(cleanupWorktree.length
      ? ["cleanup_worktree() {", ...cleanupWorktree, "}", "trap 'cleanup_worktree; exit 143' TERM"]
      : []),
    "prepare_workspace() {",
    ...cdLines,
    "}",
    '[ -r "/proc/$$/stat" ] && awk \'{print $22}\' /proc/$$/stat > "$W/pidstart" 2>/dev/null || true',
    'echo "$$" > "$W/pid.new" && mv "$W/pid.new" "$W/pid"',
    '[ -r "/proc/sys/kernel/random/boot_id" ] && cat /proc/sys/kernel/random/boot_id > "$W/boot" 2>/dev/null || true',
    'LIMIT=$(cat "$W/limit")',
    "cpu=0",
    ': > "$W/t"',
    "measure() {",
    '  times >> "$W/t"',
    "  " + runStepCmd,
    "  sample_code=$?",
    '  times >> "$W/t"',
    '  return "$sample_code"',
    "}",
    `SAMPLES=${safeSamples}`,
    "progress() {",
    '  echo "$n $1 $SAMPLES $s" > "$W/progress.new" && mv "$W/progress.new" "$W/progress"',
    "}",
    "step() {",
    "  n=$1",
    '  [ -f "$W/step-$n.sh" ] || return 0',
    '  [ -e "$W/cancel" ] && return 1',
    '  if [ "$cpu" -ge "$LIMIT" ]; then echo "$n" > "$W/overrun"; return 1; fi',
    "  s=$(now_ms)",
    '  : > "$W/s$n.out"',
    '  : > "$W/s$n.err"',
    '  rm -f "$W/s$n.metrics.json" "$W/s$n.samples.jsonl"',
    "  progress 0",
    "  code=0",
    '  if [ "$SAMPLES" -le 1 ]; then',
    '    MFILE="$W/s$n.metrics.json"',
    '    measure > "$W/s$n.out" 2> "$W/s$n.err"',
    "    code=$?",
    '    [ "$code" -eq 0 ] && progress 1',
    "  else",
    "    k=1",
    '    while [ "$k" -le "$SAMPLES" ]; do',
    '      [ -e "$W/cancel" ] && { code=130; break; }',
    '      MFILE="$W/s$n.sample-$k.metrics.json"',
    '      rm -f "$MFILE"',
    '      measure > "$W/s$n.sample-$k.out" 2> "$W/s$n.sample-$k.err"',
    "      sc=$?",
    '      cat "$W/s$n.sample-$k.out" >> "$W/s$n.out"',
    '      cat "$W/s$n.sample-$k.err" >> "$W/s$n.err"',
    '      if [ "$sc" -ne 0 ]; then code=$sc; break; fi',
    '      if [ -f "$MFILE" ]; then',
    '        tr -d \'\\n\' < "$MFILE" >> "$W/s$n.samples.jsonl"',
    "        printf '\\n' >> \"$W/s$n.samples.jsonl\"",
    "      else",
    "        mline=$(grep -E " +
      shellQuote(metricLinePattern(metricKey)) +
      ' "$W/s$n.sample-$k.out" | tail -n 1 || true)',
    '        printf \'%s\\n\' "$mline" >> "$W/s$n.samples.jsonl"',
    "      fi",
    '      progress "$k"',
    "      k=$((k+1))",
    "    done",
    "  fi",
    "  e=$(now_ms)",
    "  cpu=$(" + commandCpuMs + ")",
    '  printf \'%s %s %s\\n\' "$code" "$((e-s))" "$cpu" > "$W/s$n.exit.new" && mv "$W/s$n.exit.new" "$W/s$n.exit"',
    "  return $code",
    "}",
    "if prepare_workspace; then",
    "step 1 && step 2 && {",
    '  if [ -f "$W/step-3.sh" ]; then',
    '    if [ "$SAMPLES" -gt 1 ]; then',
    '      if awk -v expected="$SAMPLES" ' +
      shellQuote("NF { valid++ } END { exit !(NR == expected && valid == expected) }") +
      ' "$W/s2.samples.jsonl"; then step 3; else echo condition-metric-missing > "$W/s3.skipped"; fi',
    '    elif [ -s "$W/s2.metrics.json" ] || grep -Eq ' +
      shellQuote(metricLinePattern(metricKey)) +
      ' "$W/s2.out"; then step 3; else echo condition-metric-missing > "$W/s3.skipped"; fi',
    "  fi",
    "}",
    "else",
    "  echo " +
      shellQuote(
        "Failed to prepare " + workspaceMode + " workspace. No measurement commands ran.",
      ) +
      ' > "$W/s1.err"',
    '  echo "125 0 0" > "$W/s1.exit"',
    "fi",
    ...(cleanupWorktree.length ? ["cleanup_worktree", "trap - TERM"] : []),
    'if [ -f "$W/judge.cjs" ]; then',
    '  sh "$W/status.sh" > "$W/final-status" 2>/dev/null',
    '  node "$W/judge.cjs" "$W/judge-input.json" "$W/final-status" > "$W/verdict.new" 2> "$W/judge.err" && mv "$W/verdict.new" "$W/verdict"',
    "fi",
    'echo done > "$W/done.new" && mv "$W/done.new" "$W/done"',
  ].join("\n");
};

export const installScript = (spec: ChainSpec, tag: string) => {
  if (!/^NTPO_[A-F0-9]{16}$/u.test(tag)) throw new Error("Invalid marker.");
  if (!Number.isSafeInteger(spec.limit) || spec.limit < 0) throw new Error("Invalid limit.");
  const lines = [
    ...prelude(spec),
    'mkdir -p "$R" || { echo "ntpo-install root-failed"; exit 3; }',
    'if ! mkdir "$W" 2>/dev/null; then echo "ntpo-install existing"; exit 0; fi',
    'mkdir "$W/work"',
    ...spec.steps.flatMap((step) =>
      heredoc('"$W/step-' + step.index + '.sh"', step.command.replaceAll("\r\n", "\n"), tag),
    ),
    ...heredoc(
      '"$W/chain.sh"',
      chainBody(spec.metricKey, spec.workspaceMode ?? "sandbox", spec.workDir, spec.samples ?? 1),
      tag,
    ),
    ...(spec.judge
      ? [
          ...heredoc('"$W/status.sh"', statusScript(spec), tag),
          ...heredoc('"$W/judge-input.json"', spec.judge.input, tag),
          ...heredoc('"$W/judge.cjs"', spec.judge.program, tag),
        ]
      : []),
    "printf '%s\\n' " + shellQuote(String(spec.limit)) + ' > "$W/limit"',
    "if command -v setsid >/dev/null 2>&1; then",
    '  setsid sh "$W/chain.sh" "$W" </dev/null >/dev/null 2>&1 &',
    // Git Bash may omit setsid. Job control creates the separate process group
    // that cancelScript signals, and exec keeps the group leader's PID.
    'elif [ -n "${BASH_VERSION:-}" ]; then',
    "  set -m",
    '  (trap \'\' HUP; exec sh "$W/chain.sh" "$W") </dev/null >/dev/null 2>&1 &',
    "else",
    '  nohup sh "$W/chain.sh" "$W" </dev/null >/dev/null 2>&1 &',
    "fi",
    "i=0",
    'while [ ! -e "$W/pid" ] && [ "$i" -lt 200 ]; do sleep 0.05; i=$((i+1)); done',
    'if [ -e "$W/pid" ]; then echo "ntpo-install launched"; else echo "ntpo-install unconfirmed"; fi',
  ];
  return lines.join("\n") + "\n";
};

const aliveCheck = [
  'pid=$(cat "$W/pid" 2>/dev/null || true)',
  'case "$pid" in ""|0*|1|*[!0-9]*) pid="" ;; esac',
  "alive=0",
  'if [ -n "$pid" ]; then',
  '  if [ -r "/proc/$pid/stat" ]; then',
  "    st=$(awk '{print $3}' \"/proc/$pid/stat\" 2>/dev/null)",
  "    cur=$(awk '{print $22}' \"/proc/$pid/stat\" 2>/dev/null)",
  '    [ "$cur" = "$(cat "$W/pidstart" 2>/dev/null)" ] && [ "$st" != Z ] && alive=1',
  '  elif [ ! -d /proc ] && kill -0 "$pid" 2>/dev/null; then',
  "    ps_st=$(ps -o stat= -p \"$pid\" 2>/dev/null | tr -d '[:space:]')",
  '    case "$ps_st" in ""|Z*) alive=0 ;; *) alive=1 ;; esac',
  "  fi",
  "fi",
];

export const statusScript = (
  spec: Pick<ChainSpec, "runId" | "root"> & { readonly metricKey?: string | undefined },
) =>
  [
    ...prelude(spec),
    'if [ ! -d "$W" ]; then echo absent; exit 0; fi',
    "echo present",
    ...aliveCheck,
    'echo "alive $alive"',
    '[ -e "$W/boot" ] && echo "boot $(cat "$W/boot")"',
    '[ -e "$W/done" ] && echo done',
    '[ -e "$W/cancel" ] && echo cancel',
    '[ -e "$W/overrun" ] && echo "overrun $(cat "$W/overrun")"',
    '[ -e "$W/s3.skipped" ] && echo "skipped $(cat "$W/s3.skipped")"',
    '[ -s "$W/source-dirty" ] && echo "dirty $(head -c 12 "$W/source-dirty")"',
    '[ -e "$W/judge.cjs" ] && echo judged',
    '[ -e "$W/verdict" ] && echo "verdict $(base64 < "$W/verdict" | tr -d \'\\n\')"',
    ...nowMsFn,
    "active=0",
    'if [ ! -e "$W/done" ] && [ -s "$W/progress" ]; then',
    '  if read -r step count total start < "$W/progress" && printf "%s %s %s %s" "$step" "$count" "$total" "$start" | grep -Eq "^[123] [0-9]{1,2} [0-9]{1,2} [0-9]{1,15}$"; then',
    '    echo "progress $step $count $total $start $(now_ms)"',
    '    if [ "$total" -gt 1 ] && [ "$count" -lt "$total" ]; then active=$step; sample=$((count+1)); fi',
    // A stop can interrupt the sample loop before the step's exit record.
    // Only complete 'times' pairs contribute. Never invent an exit code.
    '    if [ "$alive" = 0 ] && [ -e "$W/cancel" ] && [ ! -e "$W/s$step.exit" ] && [ -s "$W/t" ]; then',
    "      cpu=$(" + commandCpuMs + ")",
    '      if [ "$cpu" -gt 0 ]; then echo "partialcpu $step $cpu"; fi',
    "    fi",
    "  fi",
    "fi",
    "for n in 1 2 3; do",
    '  [ -e "$W/s$n.exit" ] && echo "exit $n $(cat "$W/s$n.exit")"',
    ...(["out", "err"] as const).flatMap((stream) => {
      const limit = stream === "out" ? 4096 : 2048;
      return [
        '  log="$W/s$n.' + stream + '"',
        '  if [ "$active" = "$n" ] && [ -s "$W/s$n.sample-$sample.' +
          stream +
          '" ] && [ ! -e "$W/s$n.exit" ]; then log="$W/s$n.sample-$sample.' +
          stream +
          '"; fi',
        '  [ -e "$log" ] && echo "' +
          stream +
          " $n $(tail -c " +
          limit +
          ' "$log" | base64 | tr -d \'\\n\')"',
      ];
    }),
    '  [ -s "$W/s$n.metrics.json" ] && echo "metrics $n $(head -c 16384 "$W/s$n.metrics.json" | base64 | tr -d \'\\n\')"',
    '  if [ -s "$W/s$n.samples.jsonl" ] && [ "$(wc -c < "$W/s$n.samples.jsonl")" -gt 32768 ]; then',
    // Base64 of an empty JSON object marks an oversized batch as invalid without parsing a prefix.
    '    echo "samples $n e30K"',
    '  elif [ -s "$W/s$n.samples.jsonl" ]; then',
    '    echo "samples $n $(head -c 32768 "$W/s$n.samples.jsonl" | base64 | tr -d \'\\n\')"',
    "  fi",
    ...(spec.metricKey
      ? [
          '  [ -s "$W/s$n.out" ] && { ml=$(grep -E ' +
            shellQuote(metricLinePattern(spec.metricKey)) +
            ' "$W/s$n.out" | tail -n 64 | head -c 16384 || true); [ -n "$ml" ] && echo "mlines $n $(printf \'%s\' "$ml" | base64 | tr -d \'\\n\')"; }',
        ]
      : []),
    "done",
    "echo end",
  ].join("\n") + "\n";

export const cancelScript = (spec: Pick<ChainSpec, "runId" | "root">) =>
  [
    ...prelude(spec),
    'if [ ! -d "$W" ]; then echo absent; exit 0; fi',
    ': > "$W/cancel"',
    ...aliveCheck,
    'if [ "$alive" = 1 ]; then',
    // dash's kill builtin rejects "--" after an explicit signal.
    '  kill -TERM "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || exit 1',
    "  echo signalled",
    "else echo idle; fi",
  ].join("\n") + "\n";

export const parseStatusKit = () => {
  const decode64 = (value: string | undefined) =>
    value ? Buffer.from(value, "base64").toString("utf8") : "";

  const parseStatus = (output: string): ChainStatus | null => {
    const lines = output.split("\n").map((line) => line.trim());
    if (lines.includes("absent"))
      return {
        present: false,
        alive: false,
        done: false,
        cancelled: false,
        overrunAt: null,
        followUpSkipped: null,
        boot: null,
        judged: false,
        verdict: null,
        steps: { 1: null, 2: null, 3: null },
      };
    if (!lines.includes("present") || !lines.includes("end")) return null;
    const steps: Record<1 | 2 | 3, ChainStepState | null> = { 1: null, 2: null, 3: null };
    const touch = (n: 1 | 2 | 3) => {
      const current = steps[n] ?? {
        code: null,
        wallMs: null,
        cpuMs: null,
        stdout: "",
        stderr: "",
        started: true,
      };
      steps[n] = current;
      return current;
    };
    let progress: ChainStatus["progress"];
    let alive = false;
    let done = false;
    let cancelled = false;
    let overrunAt: number | null = null;
    let followUpSkipped: string | null = null;
    let sourceDirty = 0;
    let boot: string | null = null;
    let judged = false;
    let verdict: string | null = null;
    for (const line of lines) {
      const [head, ...rest] = line.split(" ");
      if (
        head === "progress" &&
        (rest.length === 4 || rest.length === 5) &&
        rest.every((part) => /^\d+$/u.test(part))
      ) {
        const [
          currentStep,
          completedSamples = -1,
          totalSamples = 0,
          stepStartedAt = -1,
          observedAt,
        ] = rest.map(Number);
        if (
          (currentStep === 1 || currentStep === 2 || currentStep === 3) &&
          completedSamples >= 0 &&
          completedSamples <= totalSamples &&
          totalSamples >= 1 &&
          totalSamples <= 20 &&
          stepStartedAt >= 0 &&
          Number.isSafeInteger(stepStartedAt)
        )
          progress = {
            currentStep,
            completedSamples,
            totalSamples,
            stepStartedAt,
            ...(observedAt !== undefined && Number.isSafeInteger(observedAt)
              ? { stepElapsedMs: Math.max(0, observedAt - stepStartedAt) }
              : {}),
          };
      } else if (head === "alive") alive = rest[0] === "1";
      else if (head === "done") done = true;
      else if (head === "cancel") cancelled = true;
      else if (head === "boot") boot = rest[0] ?? null;
      else if (head === "judged") judged = true;
      else if (head === "verdict") verdict = decode64(rest[0]);
      else if (head === "overrun") overrunAt = Number(rest[0]) || null;
      else if (head === "skipped") followUpSkipped = rest.join(" ") || "skipped";
      else if (head === "dirty" && /^\d{1,9}$/u.test(rest[0] ?? "")) sourceDirty = Number(rest[0]);
      else if (head === "partialcpu" && cancelled && !alive && !done) {
        const n = Number(rest[0]);
        const cpu = Number(rest[1]);
        if ((n === 1 || n === 2 || n === 3) && Number.isSafeInteger(cpu) && cpu > 0 && !steps[n])
          steps[n] = { ...touch(n), cpuMs: cpu };
      } else if (
        head === "exit" ||
        head === "out" ||
        head === "err" ||
        head === "metrics" ||
        head === "mlines" ||
        head === "samples"
      ) {
        const n = Number(rest[0]);
        if (n !== 1 && n !== 2 && n !== 3) continue;
        const step = touch(n);
        if (head === "exit") {
          const [code, wall, cpu] = rest.slice(1).map(Number);
          steps[n] = {
            ...step,
            code: Number.isInteger(code) ? (code ?? null) : null,
            wallMs: Number.isFinite(wall) ? (wall ?? null) : null,
            cpuMs: Number.isFinite(cpu) ? (cpu ?? null) : null,
          };
        } else if (head === "out") steps[n] = { ...step, stdout: decode64(rest[1]) };
        else if (head === "err") steps[n] = { ...step, stderr: decode64(rest[1]) };
        else if (head === "metrics") steps[n] = { ...step, metricsJson: decode64(rest[1]) };
        else if (head === "mlines") steps[n] = { ...step, metricLines: decode64(rest[1]) };
        else steps[n] = { ...step, samplesJsonl: decode64(rest[1]) };
      }
    }
    return {
      present: true,
      ...(progress && !done ? { progress } : {}),
      alive,
      done,
      cancelled,
      overrunAt,
      followUpSkipped,
      ...(sourceDirty > 0 ? { sourceDirty } : {}),
      boot,
      judged,
      verdict,
      steps,
    };
  };
  return parseStatus;
};

export const parseStatus = parseStatusKit();
