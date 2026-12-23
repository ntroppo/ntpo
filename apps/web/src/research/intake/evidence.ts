import type { ProjectEntry } from "@ntpo/contracts";

export const maxSources = 24;
export const categories = {
  records: ["실험 기록", "Experiments"],
  notes: ["문서·논문", "Documents"],
  code: ["코드·환경", "Code & environment"],
  data: ["데이터·모델", "Data & models"],
  plots: ["그림·도표", "Figures"],
} as const;
export type Category = keyof typeof categories;
export type Source = { path: string; category: Category; readable: boolean };
export type Finding = { path: string; line: number; ordinal: number } & (
  | { kind: "measurement"; metric: string; value: number; unit: string }
  | { kind: "hypothesis" | "decision" | "question" | "next"; text: string }
);
export type Measurement = Extract<Finding, { kind: "measurement" }>;
export type Intake = { files: Source[]; findings: Finding[]; skipped: string[]; partial: string[] };

export function classify(entry: ProjectEntry): Source | null {
  const path = entry.path;
  if (entry.kind !== "file" || entry.ignored || /[\\:\x00-\x1f]/.test(path)) return null;
  if (
    path
      .split("/")
      .some(
        (part) =>
          !part ||
          part.startsWith(".") ||
          /^(node_modules|vendor|__pycache__|venv|target|dist|build|coverage)$/i.test(part) ||
          /(^|[._-])(secrets?|credentials?|passwords?|tokens?|auth|private|id_rsa|api[_-]?key)([._-]|$)/i.test(
            part,
          ),
      )
  )
    return null;
  const item = (category: Category, readable = false) => ({ category, path, readable });
  if (
    /\.(csv|tsv|log|jsonl?|ndjson)$/i.test(path) &&
    !/(^|\/)(package(-lock)?|tsconfig.*|composer|manifest)\.json$/i.test(path)
  )
    return item("records", true);
  if (/\.(txt|md|mdx|rst)$/i.test(path) && !/(^|\/)requirements[^/]*\.txt$/i.test(path))
    return item("notes", true);
  if (/\.(pdf|docx?|pptx?|tex|bib)$/i.test(path)) return item("notes");
  if (/\.(parquet|arrow|xlsx?|bin|pt|pth|pkl|h5|npy|npz|safetensors|gguf|zip)$/i.test(path))
    return item("data");
  if (/\.(png|jpe?g|svg|gif|webp)$/i.test(path)) return item("plots");
  if (
    /\.(py|ipynb|js|ts|tsx|jsx|rs|java|cpp|hpp|c|h|go|r|jl|sh|toml|ya?ml|v|sv|json|txt)$|(^|\/)(makefile|dockerfile)$/i.test(
      path,
    )
  )
    return item("code");
  return null;
}

const labels: Record<string, "question" | "hypothesis" | "decision" | "next"> = {
  question: "question",
  질문: "question",
  "연구 질문": "question",
  hypothesis: "hypothesis",
  가설: "hypothesis",
  decision: "decision",
  판단: "decision",
  결정: "decision",
  next: "next",
  다음: "next",
  "다음 단계": "next",
  todo: "next",
};
const secret =
  /(?:password|secret|token|credential|authorization|api[_-]?key|bearer\s|sk-[a-z0-9]{12,})/i;
const metricName = /^[a-zA-Z가-힣][a-zA-Z0-9가-힣 _./-]{0,45}$/;
const parsedNumber =
  /^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(%|ms|s|sec|us|µs|ns|m|MB|GB|KB|초|분)?$/i;

export function extract(path: string, content: string) {
  const findings: Finding[] = [];
  let partial = false;
  const lines = content.replace(/^\uFEFF/, "").split(/\r?\n/);
  let line = 1;
  const record = (rawKey: string, raw: unknown) => {
    const key = rawKey.trim();
    if (
      !metricName.test(key) ||
      secret.test(key) ||
      /^(index|epoch|time|step|seed|timestamp|trial|run|id|date|run_id)$/i.test(key)
    )
      return;
    if (typeof raw !== "string" && typeof raw !== "number") return;
    const value = String(raw).trim();
    if (!value || secret.test(value)) return;
    if (findings.length >= 80) {
      partial = true;
      return;
    }
    const kind = Object.hasOwn(labels, key.toLowerCase()) ? labels[key.toLowerCase()] : undefined;
    if (kind) {
      findings.push({ path, line, ordinal: findings.length, kind, text: value.slice(0, 300) });
      return;
    }
    const n = parsedNumber.exec(value);
    if (n && Number.isFinite(Number(n[1])))
      findings.push({
        path,
        line,
        ordinal: findings.length,
        kind: "measurement",
        metric: key,
        value: Number(n[1]),
        unit: n[2] ?? "",
      });
  };
  const json = (data: unknown, depth = 0) => {
    if (data === null || typeof data !== "object") return;
    if (depth > 4 || findings.length >= 80) {
      partial = true;
      return;
    }
    if (Array.isArray(data)) {
      for (const row of data) json(row, depth + 1);
      return;
    }
    for (const [key, value] of Object.entries(data)) {
      if (secret.test(key)) continue;
      if (typeof value === "object") json(value, depth + 1);
      else record(key, value);
    }
  };
  if (/\.json$/i.test(path)) {
    try {
      json(JSON.parse(content.replace(/^\uFEFF/, "")));
    } catch {
      partial = true;
    }
  } else {
    const delimiter = /\.tsv$/i.test(path) ? "\t" : /\.csv$/i.test(path) ? "," : null;
    const header = delimiter
      ? lines[0]?.split(delimiter).map((x) => x.trim().replace(/^"([^"]*)"$/, "$1"))
      : undefined;
    for (const [i, row] of lines.entries()) {
      line = i + 1;
      if (!row.trim()) continue;
      if (findings.length >= 80) {
        partial = true;
        break;
      }
      if (row.length > 8192) {
        partial = true;
        continue;
      }
      if (/\.(ndjson|jsonl)$/i.test(path)) {
        try {
          json(JSON.parse(row));
        } catch {
          partial = true;
        }
        continue;
      }
      if (delimiter && header) {
        if (!i) continue;
        const cells = row.split(delimiter);
        if (cells.length !== header.length) {
          partial = true;
          continue;
        }
        cells.forEach((cell, j) =>
          record(header[j] ?? "", cell.trim().replace(/^"([^"]*)"$/, "$1")),
        );
        continue;
      }
      if (secret.test(row)) continue;
      const pair = /^\s*(?:[#*>-]+\s*)?([^:=：]{1,48})[:=：]\s*(.+)$/.exec(row);
      if (pair) record(pair[1] ?? "", pair[2]);
    }
  }
  return { findings, partial };
}

export function seriesFor(report: Intake) {
  const groups = new Map<string, Measurement[]>();
  for (const finding of report.findings)
    if (finding.kind === "measurement") {
      const key = finding.metric + (finding.unit ? " · " + finding.unit : "");
      const group = groups.get(key) ?? [];
      group.push(finding);
      groups.set(key, group);
    }
  return groups;
}

export function rolesFor(report: Intake, ko: boolean) {
  const any = (c: Category) => report.files.some((file) => file.category === c);
  return [
    any("notes") ? (ko ? "문헌·근거 검토" : "Literature review") : null,
    any("code") ? (ko ? "코드·환경 검토" : "Code & environment review") : null,
    any("records") || any("data") || any("plots")
      ? ko
        ? "결과 비교·분석"
        : "Results analysis"
      : null,
    ko ? "가설 검토" : "Hypothesis review",
  ].filter((r): r is string => r !== null);
}
export function origin(f: Finding) {
  return f.path + (/\.json$/i.test(f.path) ? "" : ":" + f.line);
}
export function describe(f: Finding, ko: boolean) {
  if (f.kind === "measurement") return f.metric + " = " + f.value + f.unit;
  const name = ko
    ? { question: "질문", hypothesis: "가설", decision: "판단", next: "다음 단계" }[f.kind]
    : f.kind;
  return name + " · " + f.text;
}

export function handover(report: Intake, ko: boolean, notes: string) {
  const literal = (value: string) =>
    value.replace(/[\r\n]+/g, " ").replace(/[\\`*_{}[\]<>!|~]/g, "\\$&");
  const title = (name: string) => "## " + name;
  const lines = [
    ko ? "# 연구 인수인계" : "# Research handover",
    ko
      ? "선택한 파일의 발췌예요. 과거 기록의 순서와 의미를 원본에서 확인해 주세요."
      : "Extracts from selected files. Verify sequence and meaning against the sources.",
    title(ko ? "내 메모" : "My notes"),
    literal(notes.trim()) || (ko ? "메모 없음" : "No notes"),
    title(ko ? "기록과 수치" : "Records and values"),
    ...report.findings.map(
      (f) => "- " + literal(describe(f, ko)) + " (" + literal(origin(f)) + ")",
    ),
    title(ko ? "추천 역할" : "Suggested roles"),
    rolesFor(report, ko).join(" · "),
    title(ko ? "선택한 자료" : "Selected sources"),
    ...report.files.map(
      (f) =>
        "- " +
        literal(f.path) +
        " · " +
        categories[f.category][ko ? 0 : 1] +
        (report.skipped.includes(f.path)
          ? ko
            ? " (읽기 실패)"
            : " (unreadable)"
          : report.partial.includes(f.path)
            ? ko
              ? " (일부만 확인)"
              : " (partial)"
            : f.readable
              ? ""
              : ko
                ? " (경로만)"
                : " (path only)"),
    ),
  ];
  return lines.join("\n");
}
