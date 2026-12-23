// Self-contained CommonJS judge executed on SSH targets without bundler/fn.toString() codegen.
export const REMOTE_JUDGE_SCRIPT = `"use strict";
const fs = require("node:fs");
const crypto = require("node:crypto");

const COPY = {
  ko: {
    enforcement: "앱 예산 한도, 물리적 제한 아님",
    reserve: (amount, unit) => amount + " " + unit + " 예약",
    check: {
      execution_evidence: "실행 근거",
      baseline_present: "기준선 측정값",
      metric_present: "지표 측정값",
      units_comparable: "단위 비교 가능",
      within_budget: "앱 예산 한도",
      follow_up_metric: "후속 탐색 지표",
    },
    outcome: {
      running: "실행 중",
      unknown: "상태 확인 필요",
      completed: "실행 완료",
      failed: "실행 실패",
      stopped: "취소 후 중지 확인",
    },
    evidenceExecution: "실행 기록",
    evidenceBaseline: "기준선 로그",
    evidenceCondition: "실험 조건 로그",
    evidenceBudget: "예산 사용",
    evidenceFollowUp: "후속 탐색 로그",
    budgetText: (spent, reserved, unit, over) =>
      "선언한 명령의 CPU 시간 " + spent + " ms · 예약 " + reserved + " " + unit + " · 앱 예산 한도, 물리적 제한 아님" + (over ? " · 예약 초과" : ""),
    skipped: (reason) => "후속 탐색 건너뜀: " + reason,
    noConclusion: (outcome) => outcome + ". 결론을 내리지 않습니다.",
    metricMissing: "지표가 누락되어 가설을 평가할 수 없습니다.",
    interpretation: (baseline, label, condition, unit, delta) =>
      "기준선 " + baseline + " → " + label + " " + condition + " " + unit + " (차이 " + delta + "). 이번 실행의 결과는 재현 확인 전까지 잠정적입니다.",
    replicationRequested: "사용자가 요청한 재현 확인 실행",
    replicationNotRun: "재현 확인 미실행 (사용자가 요청할 때만 실행)",
    checksNotPassed: (names) => "통과하지 못한 검사: " + names,
    separateStates: "실행 성공, 검사 통과, 재현, 가설 평가는 별도 상태입니다",
    withinNoise: (delta, se) => "차이 " + delta + "가 표본 변동(±SE " + se + ")의 1.96배보다 작아 판단을 보류합니다",
    changes: (label, followUp, unit) =>
      label + " 실행 결과를 반영했습니다" + (followUp !== null ? " · 같은 목표 안의 후속 탐색(새 조건) 자동 실행: " + followUp + " " + unit : ""),
    comparison: (unit) =>
      "같은 격리 작업공간·같은 측정기·같은 단위(" + unit + ")로 기준선과 조건을 측정했습니다",
    wrapUp: "여기서 마무리하고 보고서 확정",
    wrapUpWhy: "추가 실행 없이 현재 보고서를 최종 결과로 둡니다.",
    noBudget: "예산 사용 없음",
    wrapUpRisk: "재현 여부를 추가로 확인하지 않고 현재 결과로 마무리합니다.",
    replicateRemaining: "남은 예산 안에서 재현 확인",
    replicateRemainingWhy: "예약을 넘었거나 남은 예산이 부족합니다. 남은 예산만 써서 같은 조건을 다시 측정합니다.",
    replicateRemainingRisk: "예산이 작으면 중간에 멈출 수 있습니다.",
    reconfigure: "예산을 다시 정해 새 연구로 시작",
    reconfigureWhy: "앱 예산 한도를 모두 썼습니다. 한도를 늘리려면 새 연구 설정이 필요합니다.",
    reconfigureRisk: "새로 설정하기 전까지 실행하지 않습니다.",
    budgetQuestion: "앱 예산 한도에 닿았습니다. 어떻게 할까요?",
    budgetSummary: (spent, reserved, unit, remaining) =>
      "CPU 시간 " + spent + " ms · 예약 " + reserved + " " + unit + ", 남은 예산 " + remaining + " " + unit + ". 한도를 넘는 실행은 묻지 않고 진행하지 않습니다.",
    budgetNext: "예산 결정 대기: 재현 확인 또는 마무리",
    replicate: "재현 확인: 같은 조건을 한 번 더 측정",
    replicateWhy: "같은 조건에서 결과가 재현되는지 확인합니다. 직접 선택할 때만 실행합니다.",
    replicateRisk: "재현되어도 다른 조건으로 일반화되지는 않습니다.",
    otherTarget: (target) => "새 조건: " + target + "에서 같은 비교",
    otherTargetWhy: "허용된 다른 장비에서 기준선과 조건을 비교합니다. 재현 확인이 아니라 새 조건 탐색입니다.",
    otherTargetRisk: "장비 차이로 값이 달라질 수 있습니다.",
    nextQuestionDone: "실행과 자동 검사가 끝났습니다. 다음에 무엇을 할까요?",
    nextQuestionIncomplete: "실행이 끝났지만 결과가 불완전합니다. 어떻게 할까요?",
    nextSummary: (passed, total, remaining, unit) =>
      "검사 " + passed + "/" + total + " 통과, 남은 예산 " + remaining + " " + unit + ". 재현 확인은 선택할 때만 실행됩니다.",
    nextReport: "다음 결정 대기: 재현 확인, 새 조건, 마무리 중 선택",
  },
  en: {
    enforcement: "App budget limit, not physical enforcement",
    reserve: (amount, unit) => amount + " " + unit + " reserved",
    check: {
      execution_evidence: "Execution evidence",
      baseline_present: "Baseline present",
      metric_present: "Metric present",
      units_comparable: "Units comparable",
      within_budget: "Within app budget",
      follow_up_metric: "Follow-up metric",
    },
    outcome: {
      running: "Running",
      unknown: "Needs status check",
      completed: "Completed",
      failed: "Failed",
      stopped: "Stopped after cancel",
    },
    evidenceExecution: "Execution record",
    evidenceBaseline: "Baseline log",
    evidenceCondition: "Condition log",
    evidenceBudget: "Budget use",
    evidenceFollowUp: "Follow-up log",
    budgetText: (spent, reserved, unit, over) =>
      "CPU time of declared commands " + spent + " ms · reserved " + reserved + " " + unit + " · app budget limit, not physical enforcement" + (over ? " · over reservation" : ""),
    skipped: (reason) => "Follow-up skipped: " + reason,
    noConclusion: (outcome) => outcome + ". No conclusion drawn.",
    metricMissing: "The metric is missing, so the hypothesis is not assessed.",
    interpretation: (baseline, label, condition, unit, delta) =>
      "Baseline " + baseline + " → " + label + " " + condition + " " + unit + " (difference " + delta + "). Treat this run's result as provisional until replicated.",
    replicationRequested: "Replication requested by the person",
    replicationNotRun: "Replication not run (only on request)",
    checksNotPassed: (names) => "Checks not passed: " + names,
    separateStates: "Execution, checks, replication and assessment are separate states",
    withinNoise: (delta, se) => "The difference " + delta + " is within sample variance (less than 1.96 × ±SE " + se + "), so it is not assessed",
    changes: (label, followUp, unit) =>
      "Recorded the " + label + " run" + (followUp !== null ? " · follow-up exploration (new condition) ran automatically: " + followUp + " " + unit : ""),
    comparison: (unit) =>
      "Baseline and condition measured in the same isolated workspace, evaluator and unit (" + unit + ")",
    wrapUp: "Wrap up here and keep the report",
    wrapUpWhy: "Keeps the current report as the final result without more runs.",
    noBudget: "No budget used",
    wrapUpRisk: "The report keeps the current result without another replication check.",
    replicateRemaining: "Replicate within the remaining budget",
    replicateRemainingWhy: "The run went over its reservation or little budget is left. Reruns the same condition with what is left.",
    replicateRemainingRisk: "May stop early on a small budget.",
    reconfigure: "Start a new study with a new budget",
    reconfigureWhy: "The app budget is used up. Raising it needs a new study setup.",
    reconfigureRisk: "Nothing runs until you set it up again.",
    budgetQuestion: "The app budget limit was reached. What next?",
    budgetSummary: (spent, reserved, unit, remaining) =>
      "CPU time " + spent + " ms · reserved " + reserved + " " + unit + ", " + remaining + " " + unit + " left. Nothing beyond the limit runs without asking.",
    budgetNext: "Waiting for a budget decision: replicate or wrap up",
    replicate: "Replicate: measure the same condition again",
    replicateWhy: "Checks whether the result repeats under the same conditions. Runs only if you choose it.",
    replicateRisk: "Even if it replicates, it does not generalize to new conditions.",
    otherTarget: (target) => "New condition: same comparison on " + target,
    otherTargetWhy: "Compares baseline and condition on another allowed machine. A new condition, not a replication.",
    otherTargetRisk: "Hardware differences may change the values.",
    nextQuestionDone: "The run and automatic checks finished. What next?",
    nextQuestionIncomplete: "The run ended with incomplete results. What next?",
    nextSummary: (passed, total, remaining, unit) =>
      passed + "/" + total + " checks passed, " + remaining + " " + unit + " left. Replication runs only if you choose it.",
    nextReport: "Waiting for the next decision: replicate, new condition or wrap up",
  },
};

const copyOf = (locale) => (locale === "en" ? COPY.en : COPY.ko);
const digest = (text) => crypto.createHash("sha256").update(text, "utf8").digest("hex");
const decode64 = (value) => (value ? Buffer.from(value, "base64").toString("utf8") : "");
const ledgerCharge = (unit, spent, reserved) => (unit === "cpu_ms" ? Math.min(spent, reserved) : reserved);

function parseStatus(output) {
  const lines = output.split("\\n").map((line) => line.trim());
  if (lines.includes("absent")) {
    return {
      present: false, alive: false, done: false, cancelled: false,
      overrunAt: null, followUpSkipped: null, boot: null, judged: false, verdict: null,
      steps: { 1: null, 2: null, 3: null },
    };
  }
  if (!lines.includes("present") || !lines.includes("end")) return null;
  const steps = { 1: null, 2: null, 3: null };
  const touch = (n) => {
    const cur = steps[n] || { code: null, wallMs: null, cpuMs: null, stdout: "", stderr: "", started: true };
    steps[n] = cur;
    return cur;
  };
  let alive = false, done = false, cancelled = false, overrunAt = null, followUpSkipped = null, boot = null, judged = false, verdict = null;
  for (const line of lines) {
    const parts = line.split(" ");
    const head = parts[0];
    const rest = parts.slice(1);
    if (head === "alive") alive = rest[0] === "1";
    else if (head === "done") done = true;
    else if (head === "cancel") cancelled = true;
    else if (head === "boot") boot = rest[0] || null;
    else if (head === "judged") judged = true;
    else if (head === "verdict") verdict = decode64(rest[0]);
    else if (head === "overrun") overrunAt = Number(rest[0]) || null;
    else if (head === "skipped") followUpSkipped = rest.join(" ") || "skipped";
    else if (head === "partialcpu" && cancelled && !alive && !done) {
      const n = Number(rest[0]), cpu = Number(rest[1]);
      if ((n === 1 || n === 2 || n === 3) && Number.isSafeInteger(cpu) && cpu > 0 && !steps[n])
        steps[n] = Object.assign({}, touch(n), { cpuMs: cpu });
    }
    else if (head === "exit" || head === "out" || head === "err" || head === "metrics" || head === "mlines" || head === "samples") {
      const n = Number(rest[0]);
      if (n !== 1 && n !== 2 && n !== 3) continue;
      const step = touch(n);
      if (head === "exit") {
        const nums = rest.slice(1).map(Number);
        steps[n] = Object.assign({}, step, {
          code: Number.isInteger(nums[0]) ? nums[0] : null,
          wallMs: Number.isFinite(nums[1]) ? nums[1] : null,
          cpuMs: Number.isFinite(nums[2]) ? nums[2] : null,
        });
      } else if (head === "out") steps[n] = Object.assign({}, step, { stdout: decode64(rest[1]) });
      else if (head === "err") steps[n] = Object.assign({}, step, { stderr: decode64(rest[1]) });
      else if (head === "metrics") steps[n] = Object.assign({}, step, { metricsJson: decode64(rest[1]) });
      else if (head === "mlines") steps[n] = Object.assign({}, step, { metricLines: decode64(rest[1]) });
      else steps[n] = Object.assign({}, step, { samplesJsonl: decode64(rest[1]) });
    }
  }
  return { present: true, alive, done, cancelled, overrunAt, followUpSkipped, boot, judged, verdict, steps };
}

const NUMBER_RE = "(-?\\\\d+(?:\\\\.\\\\d+)?(?:[eE][+-]?\\\\d+)?)";

function summarizeNumbers(nums) {
  if (nums.length === 0) return { mean: null, stdDev: null };
  const mean = nums.reduce((sum, n) => sum + n, 0) / nums.length;
  if (nums.length < 2) return { mean, stdDev: null };
  const variance = nums.reduce((sum, n) => sum + (n - mean) ** 2, 0) / (nums.length - 1);
  return { mean, stdDev: Math.sqrt(variance) };
}

function extractJsonEntry(raw, metricKey) {
  if (!raw || typeof raw !== "object") return null;
  const metricsMap = raw.metrics && typeof raw.metrics === "object" ? raw.metrics : raw;
  const candidate =
    metricsMap[metricKey] !== undefined
      ? metricsMap[metricKey]
      : metricsMap.metric !== undefined
        ? metricsMap.metric
        : typeof raw.value === "number" || Array.isArray(raw.samples)
          ? raw
          : undefined;
  if (typeof candidate === "number" && Number.isFinite(candidate)) {
    const unit = typeof raw.unit === "string" && raw.unit.trim() ? raw.unit.trim() : null;
    return { value: candidate, unit, samples: [candidate] };
  }
  if (candidate && typeof candidate === "object") {
    const unit =
      typeof candidate.unit === "string" && candidate.unit.trim()
        ? candidate.unit.trim()
        : typeof raw.unit === "string" && raw.unit.trim()
          ? raw.unit.trim()
          : null;
    const samples = Array.isArray(candidate.samples)
      ? candidate.samples.filter((v) => typeof v === "number" && Number.isFinite(v))
      : [];
    if (samples.length > 0) {
      return { value: summarizeNumbers(samples).mean, unit, samples };
    }
    if (typeof candidate.value === "number" && Number.isFinite(candidate.value)) {
      return { value: candidate.value, unit, samples: [candidate.value] };
    }
  }
  return null;
}

function parseTextMetric(text, metricKey) {
  const jsonPrefix = /^\\s*NTPO_METRICS_JSON:\\s*(\\{.*\\})\\s*$/gmu;
  let jsonHit = null;
  for (const match of text.matchAll(jsonPrefix)) {
    if (!match[1]) continue;
    try {
      const parsed = extractJsonEntry(JSON.parse(match[1]), metricKey);
      if (parsed && parsed.value !== null) jsonHit = parsed;
    } catch {}
  }
  if (jsonHit) return Object.assign({}, jsonHit, { collector: "ntpo json metric collector v2" });
  const names = metricKey === "metric" ? "metric" : "metric|" + metricKey.replace(/[.-]/gu, "\\\\$&");
  const pattern = new RegExp("^\\\\s*(?:" + names + ")\\\\s*[=:]\\\\s*" + NUMBER_RE + "(?:\\\\s+([A-Za-z%/_-]+))?\\\\s*$", "gmu");
  let value = null, unit = null;
  for (const match of text.matchAll(pattern)) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed)) {
      value = parsed;
      unit = match[2] ? match[2].trim() : null;
    }
  }
  return { value, unit, samples: value === null ? [] : [value], collector: "ntpo stdout metric parser v1" };
}

function extractStepMetric(step, metricKey, facts) {
  if (!step) return { value: null, unit: null, samples: [], stdDev: null, collector: "ntpo stdout metric parser v1" };
  if (step.samplesJsonl != null || (facts.samples ?? 1)>1) {
    const invalid = {value:null, unit:null, samples:[], stdDev:null, collector:"ntpo incomplete or incompatible repetitions"};
    const lines=(step.samplesJsonl ?? "").split("\\n");
    if(lines.at(-1)==="") lines.pop();
    if(!lines.length || (facts.samples!==undefined && lines.length!==facts.samples))return invalid;
    const collected = [];
    let usedJson=false;
    for(const raw of lines){
      const line=raw.trim();
      if(!line)return invalid;
      try{
        const json=line.startsWith("{");
        const hit=json ? extractJsonEntry(JSON.parse(line),metricKey) : parseTextMetric(line,metricKey);
        if(!hit || hit.value===null || (hit.unit && hit.unit.trim().toLowerCase()!==facts.metricUnit.trim().toLowerCase())) return invalid;
        usedJson=usedJson || json;
        collected.push(...(hit.samples.length ? hit.samples : [hit.value]));
      }catch{
        return invalid;
      }
    }
    const {mean,stdDev}=summarizeNumbers(collected);
    if(mean===null || !Number.isFinite(mean))return invalid;
    return {value:mean, unit:facts.metricUnit, samples:collected, stdDev,collector: usedJson ? "ntpo multi-sample json collector v2" : "ntpo multi-sample stdout collector v2"};
  }
  if (step.metricsJson) {
    try {
      const parsed = extractJsonEntry(JSON.parse(step.metricsJson), metricKey);
      if (parsed && parsed.value !== null) {
        const stats = summarizeNumbers(parsed.samples);
        return { value: stats.mean !== null ? stats.mean : parsed.value, unit: parsed.unit, samples: parsed.samples, stdDev: stats.stdDev, collector: "ntpo json file collector v2" };
      }
    } catch {}
  }
  const textSource = step.metricLines ? step.metricLines + "\\n" + step.stdout : step.stdout;
  const hit = parseTextMetric(textSource, metricKey);
  const stats = summarizeNumbers(hit.samples);
  return { value: stats.mean !== null ? stats.mean : hit.value, unit: hit.unit, samples: hit.samples, stdDev: stats.stdDev, collector: hit.collector };
}

function outcomeOf(status) {
  if (!status.present) return "unknown";
  if (status.alive) return "running";
  if (status.cancelled && !status.done) return "stopped";
  if (!status.done) return "unknown";
  const base = status.steps[1], cond = status.steps[2];
  if (status.cancelled && (!cond || cond.code === null)) return "stopped";
  return base && base.code === 0 && cond && cond.code === 0 ? "completed" : "failed";
}

function lastCpu(status) {
  for (const step of [status.steps[3], status.steps[2], status.steps[1]]) {
    if (step !== null && step.cpuMs !== null) return step.cpuMs;
  }
  return 0;
}

function standardError(samples, baseline, condition) {
  if (samples < 2 || !baseline || !condition) return null;
  const n1 = baseline.samples.length, n2 = condition.samples.length, s1 = baseline.stdDev, s2 = condition.stdDev;
  if (s1 === null || s2 === null || n1 < 2 || n2 < 2) return null;
  const se = Math.sqrt((s1 * s1) / n1 + (s2 * s2) / n2);
  return Number.isFinite(se) && se > 0 ? se : null;
}

function withinNoise(baseline, condition, se) {
  return se !== null && Math.abs(condition - baseline) < 1.96 * se;
}

function judgeAssessment(direction, baseline, condition, se) {
  if (baseline === null || condition === null) return "unassessed";
  if (baseline === condition || withinNoise(baseline, condition, se)) return "inconclusive";
  return (direction === "lower_is_better" ? condition < baseline : condition > baseline) ? "supported" : "contradicted";
}

function evaluateRun(facts, status, metricKey) {
  const outcome = outcomeOf(status);
  const baselineStats = extractStepMetric(status.steps[1], metricKey, facts);
  const conditionStats = extractStepMetric(status.steps[2], metricKey, facts);
  const followUpStats = extractStepMetric(status.steps[3], metricKey, facts);
  const baseline = baselineStats.value;
  const condition = conditionStats.value;
  const followUp = followUpStats.value;
  const baselineUnit = baselineStats.unit || facts.metricUnit;
  const conditionUnit = conditionStats.unit || facts.metricUnit;
  const unitsMatch = baseline !== null && condition !== null && baselineUnit.toLowerCase() === conditionUnit.toLowerCase();
  const spent = lastCpu(status);
  const overrun = status.overrunAt !== null || (facts.budgetUnit === "cpu_ms" && spent > facts.reserved);
  const executionStatus = outcome === "completed" ? "passed" : outcome === "failed" ? "failed" : "missing";
  const checks = [
    { name: "execution_evidence", status: executionStatus, source: "ev-execution" },
    { name: "baseline_present", status: baseline === null ? "missing" : "passed", source: "ev-baseline" },
    { name: "metric_present", status: condition === null ? "missing" : "passed", source: "ev-condition" },
    { name: "units_comparable", status: baseline === null || condition === null ? "missing" : unitsMatch ? "passed" : "failed", source: "ev-condition" },
    { name: "within_budget", status: overrun ? "failed" : "passed", source: "ev-budget" },
  ];
  if (facts.hasFollowUp) {
    const step = status.steps[3];
    checks.push({
      name: "follow_up_metric",
      status: followUp !== null ? "passed" : step && step.code !== null && step.code !== 0 ? "failed" : "missing",
      source: "ev-followup",
    });
  }
  const exitCode = status.steps[2] && status.steps[2].code !== null ? status.steps[2].code : status.steps[1] && status.steps[1].code !== null ? status.steps[1].code : null;
  return {
    outcome, baseline, condition, followUp, baselineUnit, conditionUnit, baselineStats, conditionStats, spent, overrun, checks,
    assessment: outcome === "completed" && unitsMatch ? judgeAssessment(facts.metricDirection, baseline, condition, standardError(facts.samples ?? 1, baselineStats, conditionStats)) : outcome === "completed" && baseline !== null && condition !== null && !unitsMatch ? "inconclusive" : "unassessed",
    exitCode,
  };
}

function clean(value, fallback) {
  const text = value.replace(/[\\p{Cc}\\p{Cf}<>]+/gu, " ").replace(/\\s+/gu, " ").trim().slice(0, 1000);
  return text === "" ? fallback : text;
}

function stepText(label, step) {
  if (!step) return null;
  return clean(
    label + " · exit " + (step.code !== null ? step.code : "running") + " · " + (step.wallMs !== null ? step.wallMs : "?") + " ms · stdout: " + step.stdout.slice(-600) + (step.stderr ? " · stderr: " + step.stderr.slice(-200) : ""),
    label,
  );
}

function buildMaterial(facts, status, evaluation, next) {
  const evidence = [], sources = [];
  const add = (id, name, text) => {
    if (text === null) {
      sources.push({ id, attempt: facts.attemptId, digest: digest(id), name, availability: "missing" });
      return;
    }
    evidence.push({ id, text });
    sources.push({ id, attempt: facts.attemptId, digest: digest(text), name, availability: "available" });
  };
  const copy = copyOf(facts.locale);
  const outcomeText = copy.outcome[evaluation.outcome];
  add("ev-execution", copy.evidenceExecution, clean(facts.targetLabel + " · " + outcomeText + " · exit " + [1, 2, 3].map((n) => (status.steps[n] && status.steps[n].code !== null ? status.steps[n].code : "-")).join("/") + " · " + facts.placementReason, "execution"));
  add("ev-baseline", copy.evidenceBaseline, stepText("baseline", status.steps[1]));
  add("ev-condition", copy.evidenceCondition, stepText(facts.conditionLabel, status.steps[2]));
  add("ev-budget", copy.evidenceBudget, clean(copy.budgetText(evaluation.spent, facts.reserved, facts.budgetUnit, evaluation.overrun), "budget"));
  if (facts.hasFollowUp) {
    add("ev-followup", copy.evidenceFollowUp, stepText("follow-up", status.steps[3]) || (status.followUpSkipped ? clean(copy.skipped(status.followUpSkipped), "skipped") : null));
  }
  const inputVersion =
    facts.workspaceMode === "worktree" ? "isolated git worktree"
    : facts.workspaceMode === "project_cwd" ? "project working directory"
    : facts.workspaceMode === "ssh_remote" ? "ssh remote workspace"
    : "isolated empty workspace";
  const unitsComparable = evaluation.checks.some((c) => c.name === "units_comparable" && c.status === "passed");
  const sharedEvaluator = (evaluation.conditionStats && evaluation.conditionStats.collector) || (evaluation.baselineStats && evaluation.baselineStats.collector) || "ntpo stdout metric parser v1";
  const measure = (condition, value, unit, source) => ({
    condition, metric: facts.metric, unit, value, evaluator: sharedEvaluator, inputVersion,
    codeVersion: "recipe " + facts.recipeDigest.slice(0, 16), source,
  });
  const failedChecks = evaluation.checks.filter((c) => c.status !== "passed").map((c) => copy.check[c.name]);
  const execution = evaluation.outcome === "completed" ? "completed" : evaluation.outcome === "failed" || evaluation.outcome === "stopped" ? "failed" : "unknown";
  const delta = evaluation.baseline !== null && evaluation.condition !== null ? evaluation.condition - evaluation.baseline : null;
  const interpretation =
    evaluation.outcome !== "completed" ? copy.noConclusion(outcomeText)
    : delta === null || evaluation.baseline === null || evaluation.condition === null ? copy.metricMissing
    : copy.interpretation(evaluation.baseline, facts.conditionLabel, evaluation.condition, facts.metricUnit, Number(delta.toFixed(6)));
  const se = standardError(facts.samples ?? 1, evaluation.baselineStats, evaluation.conditionStats);
  const noisy = evaluation.assessment === "inconclusive" && evaluation.baseline !== null && evaluation.condition !== null && se !== null && withinNoise(evaluation.baseline, evaluation.condition, se);
  const limitation = [
    copy.enforcement,
    noisy && delta !== null ? copy.withinNoise(Number(delta.toFixed(6)), Number(se.toPrecision(3))) : null,
    facts.purpose === "replication" ? copy.replicationRequested : copy.replicationNotRun,
    failedChecks.length > 0 ? copy.checksNotPassed(failedChecks.join(", ")) : null,
    status.followUpSkipped ? copy.skipped(status.followUpSkipped) : null,
    copy.separateStates,
  ].filter((x) => x !== null).join(" · ");
  return {
    material: {
      schema: 1, synthetic: false, question: clean(facts.hypothesis, "hypothesis"), execution,
      interpretation: clean(interpretation, "interpretation"),
      changes: clean(copy.changes(facts.conditionLabel, evaluation.followUp, facts.metricUnit), "changes"),
      limitation: clean(limitation, "limitation"),
      next: clean(next, "next"),
      proposedAssessment: evaluation.assessment,
      replication: facts.purpose === "replication" ? "requested" : "not_requested",
      comparison: {
        compatible: evaluation.baseline !== null && evaluation.condition !== null && unitsComparable,
        explanation: clean(copy.comparison(facts.metricUnit), "comparison"),
        baseline: measure("baseline", evaluation.baseline, evaluation.baselineUnit || facts.metricUnit, "ev-baseline"),
        condition: measure(facts.conditionLabel, evaluation.condition, evaluation.conditionUnit || facts.metricUnit, "ev-condition"),
      },
      checks: evaluation.checks.map((c) => ({ name: copy.check[c.name], evaluator: "ntpo automatic study check v1", status: c.status, source: c.source })),
      sources,
    },
    evidence,
  };
}

function decideNext(input) {
  const copy = copyOf(input.locale);
  const opt = (fields) => Object.assign({ evidenceRef: null, commandOverride: null }, fields);
  const amount = Math.min(input.remaining, Math.max(1, input.reserved));
  const reserve = copy.reserve(amount, input.unit);
  const replicationLabel = (input.conditionLabel + "-replication").slice(0, 140);
  const wrapUp = (id, recommended) => opt({
    id, label: copy.wrapUp, rationale: copy.wrapUpWhy, resourceImpact: copy.noBudget,
    uncertainty: copy.wrapUpRisk, recommended, purpose: "exploration", amount: 0,
    targetId: input.runTargetId, conditionLabel: "wrap-up",
  });
  const comparable = input.evaluation.outcome === "completed" && input.evaluation.checks.every((c) => c.status === "passed");
  if (input.evaluation.overrun || input.remaining < 1) {
    const options = input.remaining >= 1
      ? [
          opt({
            id: "o1", label: copy.replicateRemaining, rationale: copy.replicateRemainingWhy,
            resourceImpact: reserve, uncertainty: copy.replicateRemainingRisk, recommended: false,
            purpose: "replication", amount, targetId: input.runTargetId,
            commandOverride: input.conditionCommand, conditionLabel: replicationLabel,
          }),
          wrapUp("o2", true),
        ]
      : [
          wrapUp("o1", true),
          opt({
            id: "o2", label: copy.reconfigure, rationale: copy.reconfigureWhy,
            resourceImpact: copy.noBudget, uncertainty: copy.reconfigureRisk, recommended: false,
            purpose: "budget_overrun", amount: 0, targetId: input.runTargetId, conditionLabel: "reconfigure",
          }),
        ];
    return {
      kind: "budget_overrun", question: copy.budgetQuestion,
      summary: copy.budgetSummary(input.evaluation.spent, input.reserved, input.unit, input.remaining),
      options, reportNext: copy.budgetNext,
    };
  }
  const options = [
    opt({
      id: "o1", label: copy.replicate, rationale: copy.replicateWhy, resourceImpact: reserve,
      uncertainty: copy.replicateRisk, recommended: comparable, purpose: "replication", amount,
      targetId: input.runTargetId, commandOverride: input.conditionCommand, conditionLabel: replicationLabel,
    }),
  ];
  if (input.otherTarget) {
    options.push(opt({
      id: "o2", label: copy.otherTarget(input.otherTarget.label).slice(0, 140),
      rationale: copy.otherTargetWhy, resourceImpact: reserve, uncertainty: copy.otherTargetRisk,
      recommended: false, purpose: "exploration", amount, targetId: input.otherTarget.id,
      commandOverride: input.conditionCommand, conditionLabel: ("other-target-" + input.otherTarget.id).slice(0, 140),
    }));
  }
  options.push(wrapUp(input.otherTarget ? "o3" : "o2", false));
  return {
    kind: "next_step",
    question: input.evaluation.outcome === "completed" ? copy.nextQuestionDone : copy.nextQuestionIncomplete,
    summary: copy.nextSummary(input.evaluation.checks.filter((c) => c.status === "passed").length, input.evaluation.checks.length, input.remaining, input.unit),
    options, reportNext: copy.nextReport,
  };
}

function runJudge(input, statusText, now) {
  const parsed = parseStatus(statusText);
  if (!parsed || !parsed.present) return null;
  const status = Object.assign({}, parsed, { alive: false, done: true, verdict: null });
  const evaluation = evaluateRun(input.facts, status, input.metricKey);
  const reserved = input.facts.reserved;
  const remaining = input.available + reserved - ledgerCharge(input.facts.budgetUnit, evaluation.spent, reserved);
  const decision = decideNext({
    locale: input.facts.locale, runTargetId: input.runTargetId, conditionLabel: input.facts.conditionLabel,
    conditionCommand: input.conditionCommand, reserved, remaining, unit: input.facts.budgetUnit,
    otherTarget: input.otherTarget, evaluation,
  });
  const built = buildMaterial(input.facts, status, evaluation, decision.reportNext);
  return {
    format: "ntpo-study-verdict-v1", epoch: input.epoch, decidedAt: now, status, evaluation,
    decision, material: built.material, evidence: built.evidence,
  };
}

const input = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const verdict = runJudge(input, fs.readFileSync(process.argv[3], "utf8"), Date.now());
if (!verdict) process.exit(2);
process.stdout.write(JSON.stringify(verdict));
`;
