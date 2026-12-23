import { labels } from "./comparisonEngine.ts";
import { latest, type Workspace, type Version } from "./model.ts";

const risks = [
  ["경로", /(?:[a-z]:[\\/]|\\\\|\/(?:home|Users|root|var|mnt|tmp|opt|srv|etc)\/)[^\r\n,;]*/giu],
  ["계정", /\b[\w.+-]+@[\w.-]+|(?:user(?:name)?|account|사용자명)\s*[:=]\s*\S+/giu],
  [
    "서버",
    /\b(?:\d{1,3}\.){3}\d{1,3}\b|(?:host(?:name)?|server|서버명)\s*[:=]\s*\S+|\b[\w-]+\.(?:local|internal|lan|com|net|org)\b/giu,
  ],
  [
    "비밀값",
    /(?:bearer\s+|(?:token|password|api[_-]?key|secret|비밀번호)\s*[:=]\s*["']?)[^\s"']+|(?:sk-|gh[pousr]_|github_pat_|AKIA)[\w-]{6,}|-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*/giu,
  ],
] as const;
export function redact(text: string, hidden: string[] = []) {
  const flags = new Set<string>();
  // Mask whole quoted values before individual tokens or hidden columns can split a credential.
  let body = text.replace(
    /(?:token|pass(?:word|wd)|api[_-]?key|secret|authorization|private[_-]?key|비밀번호)["']?\s*[:=]\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/giu,
    () => {
      flags.add("비밀값");
      return "[가림]";
    },
  );

  for (const val of hidden)
    if (val && body.includes(val)) {
      flags.add("숨긴 열");
      body = body.replaceAll(val, "[가림]");
    }
  for (const [label, re] of risks)
    body = body.replace(re, () => {
      flags.add(label);
      return "[가림]";
    });
  return { body, flags: [...flags] };
}
export const designFields = {
  baseline: "기준군",
  candidate: "후보",
  vary: "변경 변수",
  fixed: "통제 조건",
  protocol: "반복·측정 절차",
  metric: "주 지표",
  criterion: "판정 기준",
  limit: "자원 상한",
  stopOn: "중단 조건",
  return: "결과 파일",
};
export function prefillPlanDesign(
  state: Pick<Workspace, "comparisons">,
  claim: string,
  version: Pick<Version, "files">,
  tr: (key: string) => string = (key) => key,
): Record<keyof typeof designFields, string> {
  const comparison = latest(state.comparisons, claim);
  const base = comparison?.base;
  const metrics = comparison?.metrics;
  const field = (key: string) => tr(labels[key] ?? key);
  const checks = comparison?.results.flatMap((pair) => pair.checks) ?? [];
  const gaps = [
    ...new Set(
      checks
        .filter((c) => c.state === "mismatch" || c.state === "unrecorded")
        .map((c) => field(c.key)),
    ),
  ];
  const lower = base?.direction === "lower";
  const column =
    base && version.files.find((f) => f.name === base.file)?.columns?.[base.column - 1]?.trim();
  const unit = metrics?.[0]?.unit.trim() || base?.unit.trim();
  const direction = lower ? tr("낮을수록 좋음") : tr("높을수록 좋음");
  const model = (index: number) => metrics?.[index]?.conditions.model?.trim();
  return {
    baseline: model(0) || base?.conditions.model?.trim() || tr("현재 기준"),
    candidate:
      comparison?.candidates
        .map((row, i) => model(i + 1) || row.conditions.model?.trim() || tr("개선 후보"))
        .join(", ") || tr("개선 후보"),
    vary: comparison?.vary.map(field).join(", ") || tr("방법/모델"),
    fixed: gaps.length
      ? tr("{fields} 동일하게 통일").replace("{fields}", () => gaps.join(", "))
      : tr("입력 데이터와 측정 조건 동일하게 유지"),
    protocol: tr("동일 입력 조건에서 반복 측정"),
    metric: base
      ? (column || tr("주 지표")) + " (" + [unit, direction].filter(Boolean).join(", ") + ")"
      : tr("기준과 후보의 결과 차이"),
    criterion: !base
      ? tr("같은 조건에서 기준과 후보의 차이가 재현되는지 확인")
      : lower
        ? tr("후보가 기준보다 낮을 때 개선으로 판정")
        : tr("후보가 기준보다 높을 때 개선으로 판정"),
    limit: tr("로컬 기본 예산 (단일 실행, 최대 30분)"),
    stopOn: tr("오류, 메모리 부족, 시간 초과 시 중단"),
    return:
      version.files
        .map((f) => f.name.trim())
        .filter(Boolean)
        .join(", ") || "report.md, results.csv",
  };
}

export function exportPlan(
  requestId: string,
  revision: number,
  question: string,
  sourceIds: string[],
  design: Record<string, string>,
  sample: boolean,
) {
  const entries = Object.keys(designFields).map((key) => {
    const value = design[key]?.trim();
    if (!value) throw Error("INCOMPLETE_PLAN");
    return [key, value] as const;
  });
  if (!question.trim() || !sourceIds.length) throw Error("INCOMPLETE_PLAN");
  return {
    schemaVersion: 1,
    requestId,
    revision,
    question,
    sourceIds,
    ...Object.fromEntries(entries),
    isSample: sample,
    executionAuthorized: false as const,
  };
}

export type PacketPreview = {
  content: {
    projectId: string;
    versionId: string;
    versionHash: string;
    questionId: string;
    claimId: string;
    round: string;
    claim: string;
    quote: string;
    question: string;
    excerpts: string[];
    checks: string[][];
  };
  hash: string;
  flags: string[];
};
export function parseResponse(raw: unknown) {
  if (typeof raw !== "string" || raw.length > 65536 || new TextEncoder().encode(raw).length > 65536)
    throw Error("INVALID_PACKET");
  try {
    const text = raw.trim();
    const obj = JSON.parse(text.match(/^\x60{3}(?:json)?\s+([\s\S]*?)\s+\x60{3}$/iu)?.[1] ?? text);
    if (
      obj.schemaVersion !== 1 ||
      !["projectId", "versionId", "questionId", "claimId", "packetId", "versionHash", "hash"].every(
        (k) => typeof obj[k] === "string" && /^[\w-]{1,128}$/u.test(obj[k]),
      ) ||
      typeof obj.author !== "string" ||
      !obj.author.trim() ||
      obj.author.length > 80 ||
      typeof obj.body !== "string" ||
      !obj.body.trim() ||
      obj.body.length > 5000 ||
      !["counter", "question", "agree"].includes(obj.kind)
    )
      throw Error();
    return obj as Pick<
      PacketPreview["content"],
      "projectId" | "versionId" | "questionId" | "claimId" | "versionHash"
    > & {
      packetId: string;
      hash: string;
      kind: "counter" | "question" | "agree";
      author: string;
      body: string;
    };
  } catch {
    throw Error("INVALID_PACKET");
  }
}
