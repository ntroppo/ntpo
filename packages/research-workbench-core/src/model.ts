import type { ClaimKind, Decision, Question, compare } from "./comparisonEngine.ts";
import type { Locator } from "./locators.ts";
export type Phase = "explore" | "experiment" | "submit" | "review" | "closed";
export type RemoteBookmark = { alias: string; dir: string; pattern: string };
export interface LocalWatchBookmark {
  readonly dir: string;
  readonly pattern: string;
  readonly depth: 0 | 1;
  readonly marker?: string;
  readonly paused?: boolean;
  readonly dismissedFingerprint?: string;
}
export interface WatchFileSummary {
  readonly name: string;
  readonly size: number;
  readonly mtimeMs: number;
}
export interface WatchCandidate {
  readonly projectId: string;
  readonly dir: string;
  readonly status: "idle" | "writing" | "ready" | "error";
  readonly files: readonly WatchFileSummary[];
  readonly totalBytes: number;
  readonly fingerprint: string;
  readonly checkedAt: number;
  readonly markerFound?: boolean;
  readonly errorCode?: string;
}
export interface Project {
  linkedProjectId?: string;
  linkedEnvironmentId?: string;
  linkedStudyId?: string;
  linkedReportId?: string;
  restoredRecords?: string[];
  remote?: RemoteBookmark;
  localWatch?: LocalWatchBookmark;
  acknowledgedVersion?: string;
  stages?: import("./loop.ts").Stage[];
  id: string;
  name: string;
  goal: string;
  phase: Phase;
  due: string;
  primary: boolean;
  priority: number;
  sample: boolean;
  archived: boolean;
  revision: number;
  created: string;
  updated: string;
}
export type Kind = "markdown" | "csv" | "json" | "image";
export interface FileMeta {
  name: string;
  sha: string;
  size: number;
  kind: Kind;
  encoding: string;
  mime: string;
  columns?: string[];
  rows?: string[][];
  width?: number;
  height?: number;
}
export interface Preview {
  remote?: RemoteBookmark;
  localWatch?: LocalWatchBookmark;
  id: string;
  title: string;
  files: FileMeta[];
  hash: string;
  sample: boolean;
  duplicate?: string;
}
export interface Version {
  changed?: string[];
  id: string;
  seq: number;
  files: FileMeta[];
  hash: string;
  created: string;
  parent: string | null;
}
export interface Source {
  file: string;
  locator: Locator;
}
export function cellTitle(file: string, record: number, column: number, header?: string) {
  return [file, "R" + record + "C" + column, header?.trim().slice(0, 120)]
    .filter(Boolean)
    .join(" · ");
}
export interface Evidence extends Source {
  id: string;
  version: string;
  claim: string;
  role: "support" | "counter" | "reference" | "control";
  excerpt: string;
  digest: string;
}
export interface Claim {
  id: string;
  version: string;
  parent: string;
  kind: ClaimKind;
  quote: string;
  text: string;
  source: Source;
}
export interface MetricSource {
  file: string;
  record: number;
  column: number;
  unit: string;
  direction: "lower" | "higher";
  conditions: Record<string, string>;
}
export interface ComparisonInput {
  claim: string;
  question: Question;
  base: MetricSource;
  candidates: MetricSource[];
  vary: string[];
}
export interface Comparison extends ComparisonInput {
  metrics?: import("./metricMath.ts").Metric[];
  ruleVersion?: number;
  id: string;
  version: string;
  results: ReturnType<typeof compare>;
}
export interface Judgment {
  id: string;
  version: string;
  claim: string;
  status: Decision;
  scope: string;
  reason: string;
  prev: string;
  created: string;
  evidence: string[];
  digest: string;
}
export interface Inquiry {
  counterId?: string;
  id: string;
  version: string;
  claim: string;
  body: string;
  resolution: string;
  checkpoint: string;
}
export interface Reply {
  id: string;
  version: string;
  question: string;
  body: string;
  author: string;
  kind: "agree" | "counter" | "question" | "response";
  created: string;
}
export interface Plan {
  executionAuthorized?: false;
  parent?: string;
  id: string;
  version: string;
  question: string;
  revision: number;
  design: Record<string, string>;
  status: "draft" | "ready" | "abandoned";
  sourceIds: string[];
}
export interface RecordSet {
  versions: Version[];
  claims: Claim[];
  evidence: Evidence[];
  comparisons: Comparison[];
  decisions: Judgment[];
  questions: Inquiry[];
  replies: Reply[];
  plans: Plan[];
  checkpoints: {
    id: string;
    name: string;
    version: string;
    created: string;
    decisions: string[];
    chart: string;
    bundle?: string;
  }[];
  exports: { id: string; plan: string; revision: number; version: string; digest: string }[];
  results: { id: string; version: string; plan: string; revision: number; differences: string[] }[];
  handoffs: {
    packet?: true;
    id: string;
    version: string;
    question: string;
    body: string;
    hash: string;
    created: string;
  }[];
}
export interface Resume {
  reviewOpen?: boolean;
  version: string;
  claim: string;
  file: string;
  draft: string;
  filter: string;
  scroll: number;
  selection?: { source: Source; snippet: string } | null;
  note?: string;
  notes?: Record<string, string>;
  hidden?: Record<string, number[]>;
}
export type Peer = {
  id: string;
  actor: string;
  name: string;
  url: string;
  version: string;
  claim: string;
  kind: string;
  text: string;
  created: string;
  resolved: boolean;
};
// Personal annotations stay out of the shared review ledger and claim workflow.
export interface PassageNote {
  id: string;
  version: string;
  source: Source & { locator: Extract<Locator, { kind: "markdown_span" }> };
  quote: string;
  kind: "question" | "memo";
  body: string;
}
export interface Workspace extends RecordSet {
  passages?: PassageNote[];
  peers?: Peer[];
  project: Project;
  resume: Resume | null;
}
export interface Home {
  localWatch?: LocalWatchBookmark;
  orbit: import("./loop.ts").ResearchLoopOrbit;
  project: Project;
  review: number;
  reasons: string[];
  bytes: number;
  files?: number;
}
export interface ReportPreview {
  figure?: {
    extremes?: boolean;
    name: string;
    unit: string;
    points: { label: string; value: number }[];
  };
  relatedProjects?: string[];
  summary: string;
  headings: string[];
  files: string[];
}
export interface DocumentData {
  text: string;
  rows?: string[][];
  url?: string;
}
export interface Command {
  method: string;
  projectId: string;
  expectedRevision: number;
  requestId: string;
  input: Record<string, unknown>;
}
export type Response<T> =
  | { ok: true; revision: number; data: T }
  | { ok: false; code: string; message: string; retryable: boolean };
export type ReviewAction = "open" | "settings";
export interface Bridge {
  offline?: boolean;
  onMenu?: (fn: (action: ReviewAction) => void) => () => void;
  onWatchChanged?: (fn: (candidate: WatchCandidate) => void) => () => void;
  onClose: (flush: () => Promise<boolean>) => () => void;
  call<T>(cmd: Command): Promise<Response<T>>;
}
export const emptyResume: Resume = {
  version: "",
  claim: "",
  file: "",
  draft: "",
  filter: "",
  scroll: 0,
};
export function latest<T extends { claim: string }>(rows: T[], claim: string) {
  return rows.findLast((row) => row.claim === claim);
}
export function freshness(data: RecordSet, claim: Claim) {
  if (data.versions.some((v) => v.changed?.includes(claim.id))) return "changed";
  const decision = latest(data.decisions, claim.id);
  if (!decision) return "unreviewed";
  if (
    data.questions.some(
      (q) =>
        q.claim === claim.id &&
        !q.resolution &&
        data.replies.some((r) => r.question === q.id && r.kind === "counter"),
    )
  )
    return "unresolved";
  const refs = data.evidence.filter((e) => e.claim === claim.id);
  if (
    refs.length !== decision.evidence.length ||
    refs.some((e) => !decision.evidence.includes(e.id))
  )
    return "changed";
  return "current";
}

export function claimComparisons(state: RecordSet, claim: string) {
  return effectivePairs(state.comparisons, claim).map((entry) => entry.pair);
}
export function effectivePairs(comparisons: Comparison[], claim: string) {
  const checks = new Map<
    string,
    { pair: Comparison["results"][number]; comparison: Comparison; index: number }
  >();
  const key = (m: MetricSource) => [m.file, m.record, m.column];
  for (const item of comparisons) {
    if (item.claim !== claim) continue;
    item.candidates.forEach((candidate, index) => {
      const result = item.results[index];
      if (result)
        checks.set(JSON.stringify([item.question, key(item.base), key(candidate)]), {
          pair: result,
          comparison: item,
          index,
        });
    });
  }
  return Array.from(checks.values());
}
