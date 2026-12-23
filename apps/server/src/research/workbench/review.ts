import {
  checkDecision,
  compare,
  controls,
  csvRows,
  numeric,
  resolve,
  type Metric,
} from "../../../../../packages/research-workbench-core/src/index.ts";
import type {
  Claim,
  ComparisonInput,
  FileMeta,
  MetricSource,
  Source,
  Version,
  Workspace,
  RecordSet,
} from "../../../../../packages/research-workbench-core/src/model.ts";
import {
  latest,
  claimComparisons,
  cellTitle,
} from "../../../../../packages/research-workbench-core/src/model.ts";
import { exportPlan, redact } from "../../../../../packages/research-workbench-core/src/handoff.ts";
import { copyBytes, decode, hash, sha } from "./importWorker.ts";
// @effect-diagnostics-next-line nodeBuiltinImport:off - Worker identifiers are generated outside an Effect runtime.
import * as NodeCrypto from "node:crypto";

export function field(input: Record<string, unknown>, key: string, max = 10000) {
  const value = input[key];
  if (typeof value !== "string" || value.length > max || !value.trim())
    throw Error("REQUIRED_" + key);
  return value.trim();
}
export function find<T extends { id: string }>(rows: T[], id: unknown) {
  const item = rows.find((row) => row.id === id);
  if (!item) throw Error("CROSS_PROJECT_REF");
  return item;
}
export function sourceFile(version: Version, name: string) {
  const meta = version.files.find((f) => f.name === name);
  if (!meta) throw Error("CROSS_PROJECT_REF");
  return meta;
}
export function sourceText(root: string, meta: FileMeta) {
  const data = copyBytes(root, meta);
  return meta.kind === "image" ? "" : decode(data, meta.encoding);
}
export function excerpt(root: string, version: Version, source: Source) {
  const meta = sourceFile(version, source.file);
  const kind = source.locator.kind;
  if (
    (meta.kind === "image" && kind !== "image_region") ||
    (meta.kind === "csv" && !["csv_cell", "csv_rows"].includes(kind)) ||
    (meta.kind === "json" && kind !== "json_pointer") ||
    (meta.kind === "markdown" && kind !== "markdown_span")
  )
    throw Error("INVALID_LOCATOR");
  const result = resolve(sourceText(root, meta), source.locator);
  if (result.length > 30000) throw Error("EXCERPT_LIMIT");
  return result;
}
export function hiddenColumns(state: Workspace, incoming: unknown) {
  const map = { ...state.resume?.hidden };
  if (incoming && typeof incoming === "object")
    for (const [key, values] of Object.entries(incoming)) {
      if (!/^[0-9a-f]{64}$/u.test(key) || !Array.isArray(values)) throw Error("INVALID_COLUMN");
      map[key] = values.filter((x): x is number => Number.isSafeInteger(x) && x >= 0 && x < 2048);
    }
  return map;
}
export function shareParts(state: Workspace, input: Record<string, unknown>) {
  const q = find(state.questions, input.question);
  const c = find(state.claims, q.claim);
  const v = find(state.versions, c.version);
  const evidence = state.evidence.filter((e) => e.claim === c.id);
  const judgment = latest(state.decisions, c.id);
  const hidden = new Set<string>();
  // JSON pointers and CSV cells resolve to scalars without a key. Preserve their field context here.
  for (const item of evidence) {
    const l = item.locator;
    const fieldName =
      l.kind === "json_pointer"
        ? l.path
        : l.kind === "csv_cell" || l.kind === "csv_rows"
          ? v.files.find((f) => f.name === item.file)?.columns?.[l.column - 1]
          : "";
    if (
      fieldName &&
      /(?:token|pass(?:word|wd)|api[_-]?key|secret|authorization|private[_-]?key|비밀번호)/iu.test(
        fieldName,
      )
    ) {
      hidden.add(item.excerpt);
      if (l.kind === "json_pointer") {
        const value: unknown = JSON.parse(item.excerpt);
        if (typeof value === "string") hidden.add(value);
      }
    }
  }
  const map = hiddenColumns(state, input.hidden);
  for (const file of v.files) {
    for (const col of new Set([
      ...(state.resume?.hidden?.[file.sha] ?? []),
      ...(map[file.sha] ?? []),
    ])) {
      const header = file.columns?.[col];
      if (header) hidden.add(header);
      for (const e of evidence) {
        if (
          e.file === file.name &&
          (e.locator.kind === "csv_cell" || e.locator.kind === "csv_rows") &&
          e.locator.column === col + 1
        )
          for (const value of e.excerpt.split("\n")) hidden.add(value);
      }
      for (const pair of claimComparisons(state, c.id))
        for (const check of pair.checks)
          if (check.key === header) {
            hidden.add(check.a);
            hidden.add(check.b);
          }
    }
  }
  return { q, c, v, hidden, evidence, judgment };
}
export function handoff(state: Workspace, input: Record<string, unknown>) {
  const { q, c, v, hidden, evidence, judgment } = shareParts(state, input);
  const entries = [
    (state.project.sample ? "[예제] " : "") + state.project.name + " · v" + v.seq,
    "원문 인용  “" + c.quote + "”",
    ...evidence.map((e) => e.file + " " + JSON.stringify(e.locator) + " · " + e.excerpt),
  ];
  for (const pair of claimComparisons(state, c.id)) {
    entries.push(
      ...pair.checks
        .filter((x) => x.state === "mismatch" || x.state === "unrecorded")
        .map((x) => x.key + " · " + (x.a || "미기록") + " / " + (x.b || "미기록")),
    );
  }
  entries.push("확인 요청  " + q.body);
  if (input.include === true && judgment)
    entries.push("내 판단  " + judgment.status + " · " + judgment.reason);
  const preview = redact(
    entries.join("\n"),
    Array.from(hidden).sort((a, b) => b.length - a.length),
  );
  return { ...preview, hash: sha(preview.body), question: q.id, version: c.version };
}
export type Add = <K extends keyof RecordSet>(name: K, record: RecordSet[K][number]) => void;
export function review(
  root: string,
  state: Workspace,
  method: string,
  input: Record<string, unknown>,
  add: Add,
  now: string,
) {
  const id = NodeCrypto.randomUUID();
  const version = find(state.versions, input.version);
  const versionId = version.id;
  if (method === "checkpoints.answer") {
    const q = find(state.questions, input.question);
    const target = find(state.checkpoints, q.checkpoint);
    if (q.version !== target.version || versionId !== state.versions.at(-1)?.id || q.resolution)
      throw Error("SOURCE_CHANGED");
    add("replies", {
      id,
      version: versionId,
      question: q.id,
      kind: "response",
      body: field(input, "body"),
      author: "나",
      created: now,
    });
    return id;
  }
  if (method === "checkpoints.save") {
    add("checkpoints", {
      id,
      version: versionId,
      name: field(input, "name", 80),
      created: now,
      decisions: state.claims
        .filter((c) => c.version === versionId)
        .flatMap((c) => {
          const judgment = latest(state.decisions, c.id);
          return judgment ? [judgment.id] : [];
        }),
      chart: String(input.chart ?? ""),
      bundle: version.hash,
    });
    return id;
  }
  function recordEvidence(
    claim: string,
    source: Source,
    role: "support" | "counter" | "reference" | "control",
    value: string,
  ) {
    const record = {
      claim,
      version: versionId,
      id: NodeCrypto.randomUUID(),
      file: source.file,
      locator: source.locator,
      role,
      excerpt: value,
      digest: sha(value),
    };
    add("evidence", record);
    return record;
  }
  if (method === "claims.observeCell") {
    const { file, record, column } = input;
    if (
      typeof file !== "string" ||
      typeof record !== "number" ||
      record < 2 ||
      typeof column !== "number"
    )
      throw Error("INVALID_CELL");
    const source: Source = { file, locator: { kind: "csv_cell", record, column } };
    const quote = excerpt(root, version, source);
    if (numeric(quote).kind !== "number") throw Error("INVALID_CELL");
    const existing = state.claims.find((item) => {
      const locator = item.source.locator;
      return (
        item.version === versionId &&
        !item.parent &&
        item.source.file === file &&
        locator.kind === "csv_cell" &&
        locator.record === record &&
        locator.column === column
      );
    });
    if (existing) return existing.id;
    const text = cellTitle(file, record, column, sourceFile(version, file).columns?.[column - 1]);
    add("claims", { id, version: versionId, quote, text, kind: "observation", parent: "", source });
    recordEvidence(id, source, "support", quote);
    return id;
  }
  if (method === "claims.create") {
    const source = input.source as Source;
    const quote = excerpt(root, version, source);
    const parent = input.parent ? find(state.claims, input.parent) : undefined;
    const cellRevision =
      source.locator.kind === "csv_cell" &&
      parent?.version === versionId &&
      hash(parent.source) === hash(source);
    if (!quote.trim() || (source.locator.kind !== "markdown_span" && !cellRevision))
      throw Error("INVALID_SPAN");
    add("claims", {
      id,
      version: versionId,
      quote,
      text: field(input, "text"),
      kind: input.kind as Claim["kind"],
      parent: parent?.id ?? "",
      source,
    });
    if (cellRevision) recordEvidence(id, source, "support", quote);
    return id;
  }
  const c = find(state.claims, input.claim);
  if (c.version !== versionId) throw Error("CROSS_PROJECT_REF");
  const base = { claim: c.id, version: versionId };
  const refs = state.evidence.filter((e) => e.claim === c.id);
  const questions = state.questions.filter((q) => q.claim === c.id && !q.resolution);
  const applicable = claimComparisons(state, c.id);
  function attach(source: Source, role: "support" | "counter" | "reference" | "control") {
    const value = excerpt(root, version, source);
    const existing = refs.find(
      (e) => e.file === source.file && hash(e.locator) === hash(source.locator) && e.role === role,
    );
    if (existing) return existing.id;
    const record = recordEvidence(c.id, source, role, value);
    refs.push(record);
    return record.id;
  }
  switch (method) {
    case "claims.link":
      return attach(input.source as Source, field(input, "role") as "support");
    case "comparisons.check": {
      const data = input as unknown as ComparisonInput;
      if (
        !Array.isArray(data.candidates) ||
        data.candidates.length < 1 ||
        data.candidates.length > 5 ||
        !Array.isArray(data.vary)
      )
        throw Error("INVALID_COMPARISON");
      const used = new Set<string>();
      function metric(source: MetricSource): Metric & { evidence: string } {
        const meta = sourceFile(version, source.file);
        if (
          meta.kind !== "csv" ||
          source.record < 2 ||
          !["lower", "higher"].includes(source.direction)
        )
          throw Error("INVALID_METRIC");
        const key = JSON.stringify([source.file, source.record, source.column]);
        if (used.has(key)) throw Error("DUPLICATE_METRIC");
        used.add(key);
        const rows = csvRows(sourceText(root, meta));
        const columns = rows.next().value as string[];
        if (
          !columns[source.column - 1] ||
          new Set(columns).size !== columns.length ||
          columns[source.column - 1] !==
            sourceFile(version, data.base.file).columns?.[data.base.column - 1]
        )
          throw Error("INVALID_METRIC");
        let row: string[] = [];
        for (let i = 2; i <= source.record; i++) {
          const item = rows.next();
          if (item.done) throw Error("INVALID_CELL");
          row = item.value;
        }
        const result = numeric(row[source.column - 1]);
        if (result.kind !== "number") throw Error("INVALID_METRIC");
        const conditions: Record<string, string> = {};
        for (const k of controls(data.question)) {
          const index = columns.indexOf(k);
          conditions[k] = (index < 0 ? source.conditions[k] : row[index])?.trim() ?? "";
        }
        const unit = (row[columns.indexOf("unit")] ?? source.unit).trim();
        if (
          (data.question === "accuracy" || data.question === "loss") &&
          unit === "%" &&
          conditions.scale === "0-1"
        )
          throw Error("AMBIGUOUS_SCALE");
        if (
          data.question === "accuracy" &&
          (result.value < 0 || result.value > (unit === "%" ? 100 : 1))
        )
          throw Error("AMBIGUOUS_SCALE");
        const normalized = { value: result.value, unit, direction: source.direction, conditions };
        const evidence = attach(
          {
            file: source.file,
            locator: { kind: "csv_cell", record: source.record, column: source.column },
          },
          "reference",
        );
        return { ...normalized, evidence };
      }
      const baseline = metric(data.base),
        candidates = data.candidates.map(metric);
      const results = compare(data.question, baseline, candidates, data.vary);
      const metrics = [baseline, ...candidates];
      add("comparisons", {
        ...base,
        id,
        question: data.question,
        base: data.base,
        candidates: data.candidates,
        vary: data.vary,
        results,
        metrics,
        ruleVersion: 1,
      });
      return id;
    }
    case "questions.create": {
      const checkpoint = input.checkpoint ? find(state.checkpoints, input.checkpoint) : null;
      if (checkpoint && checkpoint.version !== versionId) throw Error("CROSS_PROJECT_REF");
      add("questions", {
        ...base,
        id,
        body: field(input, "body"),
        resolution: "",
        counterId: refs.find((e) => e.role === "counter" && e.id === input.counterId)?.id ?? "",
        checkpoint: checkpoint?.id ?? "",
      });
      return id;
    }
    case "questions.reply": {
      const q = find(questions, input.question);
      if (!["agree", "counter", "question"].includes(String(input.kind)))
        throw Error("INVALID_REPLY");
      add("replies", {
        id,
        version: versionId,
        question: q.id,
        body: field(input, "body"),
        author: field(input, "author", 80),
        kind: input.kind as "agree",
        created: now,
      });
      return id;
    }
    case "claims.decide": {
      const status = input.status as "supported" | "needs_evidence" | "rejected";
      const reason = String(input.reason ?? ""),
        scope = String(input.scope ?? "");
      const counter =
        refs.filter(
          (e) =>
            e.role === "counter" &&
            !state.questions.some((q) => q.claim === c.id && q.resolution && q.counterId === e.id),
        ).length +
        questions.filter((q) =>
          state.replies.some((r) => r.question === q.id && r.kind === "counter"),
        ).length;
      const newQuestion =
        status === "needs_evidence" && input.newQuestion !== undefined
          ? field(input, "newQuestion")
          : null;
      checkDecision({
        status,
        kind: c.kind,
        reason,
        scope,
        questions: questions.length + (newQuestion ? 1 : 0),
        support: refs.filter((e) => e.role === "support").length,
        counter,
        control: refs.some((e) => e.role === "control"),
        comparisons: applicable.map((r) => r.status),
      });
      for (const e of refs)
        if (sha(excerpt(root, version, e)) !== e.digest) throw Error("EVIDENCE_CORRUPTED");
      if (newQuestion) {
        add("questions", {
          ...base,
          id: NodeCrypto.randomUUID(),
          body: newQuestion,
          resolution: "",
          checkpoint: "",
        });
      }
      add("decisions", {
        ...base,
        id,
        reason,
        scope,
        status,
        prev: latest(state.decisions, c.id)?.id ?? "",
        created: now,
        evidence: refs.map((e) => e.id),
        digest: hash([refs, applicable]),
      });
      return id;
    }
    case "plans.save": {
      const proposed =
        input.newQuestion &&
        (input.status === "draft" || input.status === "ready") &&
        !input.plan &&
        !input.question
          ? {
              ...base,
              id: NodeCrypto.randomUUID(),
              body: field(input, "newQuestion"),
              resolution: "",
              checkpoint: "",
              counterId: "",
            }
          : null;
      const question = proposed ?? find(state.questions, input.question);
      if (question.claim !== c.id) throw Error("CROSS_PROJECT_REF");
      const prior = input.plan ? find(state.plans, input.plan) : null;
      if (prior && prior.question !== question.id) throw Error("CROSS_PROJECT_REF");
      const design = input.design as Record<string, string>;
      if (
        !design ||
        typeof design !== "object" ||
        Object.values(design).some((x) => typeof x !== "string")
      )
        throw Error("INVALID_PLAN");
      const revision = (prior?.revision ?? 0) + 1;
      const sourceIds = [c.id, ...refs.map((e) => e.id)];
      const status =
        input.status === "ready" ? "ready" : input.status === "abandoned" ? "abandoned" : "draft";
      if (status === "ready")
        exportPlan(
          id,
          revision,
          design.question?.trim() || question.body,
          sourceIds,
          design,
          state.project.sample,
        );
      if (proposed) add("questions", proposed);
      add("plans", {
        id,
        question: question.id,
        revision,
        design,
        status,
        version: versionId,
        sourceIds,
        parent: prior?.id ?? "",
        executionAuthorized: false,
      });
      return id;
    }
    default:
      throw Error("UNKNOWN_METHOD");
  }
}
