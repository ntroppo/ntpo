export type StudyLocale = "ko" | "en";

export type CheckCode =
  | "execution_evidence"
  | "baseline_present"
  | "metric_present"
  | "units_comparable"
  | "within_budget"
  | "follow_up_metric"
  | "guardrail_passed";

export type OutcomeCode = "running" | "unknown" | "completed" | "failed" | "stopped";

export const studyCopyTables = () => {
  const ko = {
    enforcement: "앱 예산 한도, 물리적 제한 아님",
    compassMetric: (metric: string, unit: string, direction: string) =>
      `지표: ${metric} (${unit}, ${direction === "lower_is_better" ? "낮을수록 좋음" : "높을수록 좋음"})`,
    compassBudget: (ceiling: number, unit: string) =>
      `예산: ${ceiling} ${unit} (앱 예산 한도, 물리적 제한 아님)`,
    planQuestion: (hypothesis: string) => `${hypothesis}: 어떤 실행 계획으로 진행할까요?`,
    planSummary: (hypothesis: string, targets: string, ceiling: number, unit: string) =>
      `가설 "${hypothesis}"을 검증하려고 ${targets} 대상과 ${ceiling} ${unit} 예산(앱 예산 한도, 물리적 제한 아님)으로 실행 계획을 제안합니다.`,
    optionStandard: (target: string) => `표준 실행: ${target}에서 기준선과 실험 조건 비교`,
    optionStandardWhy: (metric: string, unit: string) =>
      `${metric}(${unit}) 기준으로 가설을 직접 검증하고 자동 검사를 수행합니다.`,
    reserve: (amount: number, unit: string) => `${amount} ${unit} 예약`,
    reserveWithin: (amount: number, unit: string, ceiling: number) =>
      `${amount} ${unit} 예약 (앱 예산 한도 ${ceiling} ${unit} 이내)`,
    optionStandardRisk: (samples: number) =>
      `한 번의 실행에서 명령별로 ${samples}회 측정합니다. 재현 확인 전까지는 잠정 결과입니다.`,
    optionLight: (target: string) => `빠른 확인: ${target}에서 1회만 측정`,
    optionLightWhy:
      "예산을 적게 써서 명령이 돌아가고 지표가 찍히는지 먼저 확인합니다. 후속 명령은 실행하지 않습니다.",
    optionLightRisk: "1회 측정이라 차이가 잡음인지 구분할 수 없습니다.",
    optionPlaced: (target: string) => `정책이 고른 다른 대상: ${target}에 배치`,
    optionPlacedWhy: (target: string, rule: string) =>
      `허용된 다른 대상(${target})에서 같은 실험을 백그라운드로 실행합니다. ${rule}`,
    optionPlacedRisk: "원격 장비 상태에 따라 지연되거나 연결 복구를 기다릴 수 있습니다.",
    optionExtended: (target: string, samples: number) =>
      `신뢰도 높이기: ${target}에서 명령별 ${samples}회 측정`,
    optionExtendedWhy: "측정 횟수를 늘려 차이가 표본 변동보다 큰지 확인합니다.",
    optionExtendedRisk: "예산을 더 쓰고 시간이 더 걸립니다.",
    freeTextLabel: (label: string, text: string) => `${label} · 반영: ${text}`,
    freeTextQuestion: (text: string) => `직접 답변 반영 제안: ${text}`,
    freeTextUnparsedQuestion: (text: string) => `자동으로 반영하지 못한 요청: ${text}`,
    freeTextSummary: (text: string, changes: string) =>
      `요청("${text}")에서 바꾼 항목: ${changes}. 명령이나 코드 변경은 자동 반영되지 않으니 대화에서 설계를 고쳐 주세요. 확정 전까지 실행되지 않습니다.`,
    freeTextUnparsed: (text: string) =>
      `요청("${text}")에서 바꿀 실행 조건을 찾지 못해 계획을 바꾸지 않았습니다. 명령이나 코드를 바꾸려면 대화에서 설계를 고쳐 주세요.`,
    changeSamples: (n: number, clamped: boolean) =>
      `측정 횟수 ${n}회${clamped ? " (허용 범위 1~20회로 조정)" : ""}`,
    changeSkipFollowUp: "후속 명령 생략",
    changeBudget: (amount: number, unit: string, clamped: boolean) =>
      `예약 ${amount} ${unit}${clamped ? " (예산 한도로 조정)" : ""}`,
    journalRevised: (text: string, changes: string) => `계획 수정 요청 "${text}" → ${changes}`,
    journalUnparsed: (text: string) =>
      `계획 수정 요청 "${text}" → 자동으로 바꾼 조건 없음. 대화에서 설계를 고쳐야 합니다.`,
    coordinator: {
      absent: "조정기 없음: 새 판단과 배치가 멈췄습니다. 실행 중인 작업은 유지됩니다",
      reconciling: "조정기 재개: 새 판단 전에 기존 작업 상태부터 확인하는 중",
      ssh: "SSH 조정기 활성: 앱이 꺼져 있어도 SSH 장비가 실행·검사·보고서·다음 질문까지 이어갑니다",
      local: "로컬 조정기 활성: 앱을 닫아도 승인된 실행은 계속됩니다",
    },
    emptyInterpretation: "승인된 계획이 대기 중입니다. 아직 실험이 실행되지 않았습니다.",
    emptyChanges: "최초 연구 계획을 확정했습니다.",
    emptyLimitation: "앱 예산 한도, 물리적 제한 아님. 아직 측정 결과가 없습니다.",
    emptyNext: "조정기가 허용된 대상에 첫 실행을 배치할 때까지 기다립니다.",
    emptyComparison: "아직 실험 측정값이 수집되지 않았습니다.",
    check: {
      execution_evidence: "실행 근거",
      baseline_present: "기준선 측정값",
      metric_present: "지표 측정값",
      units_comparable: "단위 비교 가능",
      within_budget: "앱 예산 한도",
      follow_up_metric: "후속 탐색 지표",
      guardrail_passed: "보호 지표 기준",
    } satisfies Record<CheckCode, string>,
    outcome: {
      running: "실행 중",
      unknown: "상태 확인 필요",
      completed: "실행 완료",
      failed: "실행 실패",
      stopped: "취소 후 중지 확인",
    } satisfies Record<OutcomeCode, string>,
    evidenceExecution: "실행 기록",
    evidenceBaseline: "기준선 로그",
    evidenceCondition: "실험 조건 로그",
    evidenceBudget: "예산 사용",
    evidenceFollowUp: "후속 탐색 로그",
    budgetText: (spent: number, reserved: number, unit: string, over: boolean) =>
      `선언한 명령의 CPU 시간 ${spent} ms · 예약 ${reserved} ${unit} · 앱 예산 한도, 물리적 제한 아님${over ? " · 예약 초과" : ""}`,
    skipped: (reason: string) => `후속 탐색 건너뜀: ${reason}`,
    noConclusion: (outcome: string) => `${outcome}. 결론을 내리지 않습니다.`,
    metricMissing: "지표가 누락되어 가설을 평가할 수 없습니다.",
    interpretation: (
      baseline: number,
      label: string,
      condition: number,
      unit: string,
      delta: number,
    ) =>
      `기준선 ${baseline} → ${label} ${condition} ${unit} (차이 ${delta}). 이번 실행의 결과는 재현 확인 전까지 잠정적입니다.`,
    replicationRequested: "사용자가 요청한 재현 확인 실행",
    replicationNotRun: "재현 확인 미실행 (사용자가 요청할 때만 실행)",
    checksNotPassed: (names: string) => `통과하지 못한 검사: ${names}`,
    guardrailItem: (metric: string, value: number | null, limit: string) =>
      value === null
        ? `${metric} 측정값 없음 (기준 ${limit})`
        : `${metric} ${value} (기준 ${limit})`,
    guardrailFailed: (items: string) => `보호 지표 기준을 지키지 못했어요: ${items}`,
    separateStates: "실행 성공, 검사 통과, 재현, 가설 평가는 별도 상태입니다",
    worktreeDirty: (files: number) =>
      `원본 저장소에 커밋하지 않은 변경 ${files}개가 있었지만 격리 작업 트리는 커밋된 HEAD만 측정했습니다`,
    changes: (label: string, followUp: number | null, unit: string) =>
      `${label} 실행 결과를 반영했습니다` +
      (followUp !== null
        ? ` · 같은 목표 안의 후속 탐색(새 조건) 자동 실행: ${followUp} ${unit}`
        : ""),
    comparison: (unit: string) =>
      `같은 격리 작업공간·같은 측정기·같은 단위(${unit})로 기준선과 조건을 측정했습니다`,
    wrapUp: "여기서 마무리하고 보고서 확정",
    wrapUpWhy: "추가 실행 없이 현재 보고서를 최종 결과로 둡니다.",
    noBudget: "예산 사용 없음",
    wrapUpRisk: "재현 여부를 추가로 확인하지 않고 현재 결과로 마무리합니다.",
    replicateRemaining: "남은 예산 안에서 재현 확인",
    replicateRemainingWhy:
      "예약을 넘었거나 남은 예산이 부족합니다. 남은 예산만 써서 같은 조건을 다시 측정합니다.",
    replicateRemainingRisk: "예산이 작으면 중간에 멈출 수 있습니다.",
    reconfigure: "예산을 다시 정해 새 연구로 시작",
    reconfigureWhy: "앱 예산 한도를 모두 썼습니다. 한도를 늘리려면 새 연구 설정이 필요합니다.",
    reconfigureRisk: "새로 설정하기 전까지 실행하지 않습니다.",
    budgetQuestion: "앱 예산 한도에 닿았습니다. 어떻게 할까요?",
    budgetSummary: (spent: number, reserved: number, unit: string, remaining: number) =>
      `CPU 시간 ${spent} ms · 예약 ${reserved} ${unit}, 남은 예산 ${remaining} ${unit}. 한도를 넘는 실행은 묻지 않고 진행하지 않습니다.`,
    budgetNext: "예산 결정 대기: 재현 확인 또는 마무리",
    replicate: "재현 확인: 같은 조건을 한 번 더 측정",
    replicateWhy: "같은 조건에서 결과가 재현되는지 확인합니다. 직접 선택할 때만 실행합니다.",
    replicateRisk: "재현되어도 다른 조건으로 일반화되지는 않습니다.",
    increaseSamples: (n: number) => `신뢰도 높이기: 명령별 ${n}회로 늘려 재측정`,
    increaseSamplesWhy:
      "측정 차이가 표본 변동 안에 있어 결론을 보류했어요. 횟수를 늘려 신호와 잡음을 구분해 보세요.",
    increaseSamplesPowerWhy: (n: number, percent: number) =>
      `측정 차이가 표본 변동 안에 있어 결론을 보류했어요. 지금의 차이와 변동이 유지된다면 명령별 ${n}회 측정에서 차이를 확인할 확률은 약 ${percent}%예요.`,
    increaseSamplesRisk: "측정 횟수가 늘어나 예산과 시간이 더 듭니다.",
    wrapUpNegativeWhy:
      "가설에 반하는 결과가 나왔어요. 현재 보고서로 마무리하고 다음 가설로 분기할 수 있어요.",
    otherTarget: (target: string) => `새 조건: ${target}에서 같은 비교`,
    otherTargetWhy:
      "허용된 다른 장비에서 기준선과 조건을 비교합니다. 재현 확인이 아니라 새 조건 탐색입니다.",
    otherTargetRisk: "장비 차이로 값이 달라질 수 있습니다.",
    nextQuestionDone: "실행과 자동 검사가 끝났습니다. 다음에 무엇을 할까요?",
    nextQuestionIncomplete: "실행이 끝났지만 결과가 불완전합니다. 어떻게 할까요?",
    nextSummary: (passed: number, total: number, remaining: number, unit: string) =>
      `검사 ${passed}/${total} 통과, 남은 예산 ${remaining} ${unit}. 재현 확인은 선택할 때만 실행됩니다.`,
    nextReport: "다음 결정 대기: 재현 확인, 새 조건, 마무리 중 선택",
    placementRule: {
      "fast-result": "빠른 결과: 예상 시간이 짧은 장비, 다음으로 덜 바쁜 장비",
      "throughput-fairness": "많은 실험: 빈 슬롯이 많은 장비, 이 연구가 덜 쓴 장비로 분산",
      "resource-saving": "자원 절약: 낮은 비용 등급, 작은 CPU 한도",
    },
    placementChosen: (
      rule: string,
      target: string,
      free: number,
      slots: number,
      tier: number,
      estimate: number | null,
    ) => `${rule} → ${target} (빈 슬롯 ${free}/${slots}, 등급 ${tier}, 예상 ${estimate ?? "모름"})`,
    placementNone: (rule: string) => `${rule} → 배치 가능한 장비 없음`,
    placementExcluded: (list: string) => ` · 제외: ${list}`,
    placementPerson: (target: string) => `사람이 선택한 대상: ${target}`,
    refusal: {
      allowed: "허용 목록 밖",
      runtime: "런타임 없음",
      data: "데이터 접근 불가",
      slots: "동시 작업 한도",
      cpu: "CPU 한도 초과",
      ram: "메모리 한도 초과",
      wall: "시간 한도 초과",
      budget: "앱 예산 부족",
    },
  };

  const en: typeof ko = {
    enforcement: "App budget limit, not physical enforcement",
    compassMetric: (metric, unit, direction) =>
      `Metric: ${metric} (${unit}, ${direction === "lower_is_better" ? "lower is better" : "higher is better"})`,
    compassBudget: (ceiling, unit) =>
      `Budget: ${ceiling} ${unit} (app budget limit, not physical enforcement)`,
    planQuestion: (hypothesis) => `${hypothesis}: which plan should we run?`,
    planSummary: (hypothesis, targets, ceiling, unit) =>
      `To test "${hypothesis}", this plan uses ${targets} with a budget of ${ceiling} ${unit} (app budget limit, not physical enforcement).`,
    optionStandard: (target) => `Standard run: compare baseline and condition on ${target}`,
    optionStandardWhy: (metric, unit) =>
      `Tests the hypothesis directly on ${metric} (${unit}) and runs the automatic checks.`,
    reserve: (amount, unit) => `${amount} ${unit} reserved`,
    reserveWithin: (amount, unit, ceiling) =>
      `${amount} ${unit} reserved (within the ${ceiling} ${unit} app budget)`,
    optionStandardRisk: (samples) =>
      `One run measures each command ${samples === 1 ? "once" : `${samples} times`}. Treat the result as provisional until replicated.`,
    optionLight: (target) => `Quick check on ${target}: one measurement`,
    optionLightWhy:
      "Uses little budget to confirm the commands run and print the metric. Skips the follow-up command.",
    optionLightRisk: "One measurement cannot tell a real difference from noise.",
    optionPlaced: (target) => `Another target chosen by the policy: ${target}`,
    optionPlacedWhy: (target, rule) =>
      `Runs the same experiment in the background on the other allowed target (${target}). ${rule}`,
    optionPlacedRisk: "The remote machine may be slower or wait for a reconnect.",
    optionExtended: (target, samples) =>
      `Higher confidence on ${target}: ${samples} measurements per command`,
    optionExtendedWhy: "More measurements show whether the difference is larger than sample noise.",
    optionExtendedRisk: "Uses more budget and takes longer.",
    freeTextLabel: (label, text) => `${label} · with: ${text}`,
    freeTextQuestion: (text) => `Revised proposal from your answer: ${text}`,
    freeTextUnparsedQuestion: (text) => `Request not applied automatically: ${text}`,
    freeTextSummary: (text, changes) =>
      `Changed from your request ("${text}"): ${changes}. Command or code changes are not applied automatically, so revise the design in chat. Nothing runs until you confirm.`,
    freeTextUnparsed: (text) =>
      `No run settings were found in your request ("${text}"), so the plan is unchanged. To change commands or code, revise the design in chat.`,
    changeSamples: (n, clamped) =>
      `${n} ${n === 1 ? "measurement" : "measurements"}${clamped ? " (kept within 1-20)" : ""}`,
    changeSkipFollowUp: "follow-up skipped",
    changeBudget: (amount, unit, clamped) =>
      `${amount} ${unit} reserved${clamped ? " (capped at the budget limit)" : ""}`,
    journalRevised: (text, changes) => `Plan change requested "${text}" → ${changes}`,
    journalUnparsed: (text) =>
      `Plan change requested "${text}" → no settings changed automatically. Revise the design in chat.`,
    coordinator: {
      absent: "No coordinator: new decisions and placement are paused. Running jobs are kept",
      reconciling: "Coordinator resumed: checking existing jobs before any new decision",
      ssh: "SSH coordinator active: the SSH machine carries runs, checks, the report and the next question while the app is closed",
      local: "Local coordinator active: approved runs continue when the app closes",
    },
    emptyInterpretation: "The approved plan is waiting. No experiment has run yet.",
    emptyChanges: "Confirmed the first study plan.",
    emptyLimitation: "App budget limit, not physical enforcement. No measurements yet.",
    emptyNext: "Waiting for the coordinator to place the first run on an allowed target.",
    emptyComparison: "No experiment measurements have been collected yet.",
    check: {
      execution_evidence: "Execution evidence",
      baseline_present: "Baseline present",
      metric_present: "Metric present",
      units_comparable: "Units comparable",
      within_budget: "Within app budget",
      follow_up_metric: "Follow-up metric",
      guardrail_passed: "Guardrail limits",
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
      `CPU time of declared commands ${spent} ms · reserved ${reserved} ${unit} · app budget limit, not physical enforcement${over ? " · over reservation" : ""}`,
    skipped: (reason) => `Follow-up skipped: ${reason}`,
    noConclusion: (outcome) => `${outcome}. No conclusion drawn.`,
    metricMissing: "The metric is missing, so the hypothesis is not assessed.",
    interpretation: (baseline, label, condition, unit, delta) =>
      `Baseline ${baseline} → ${label} ${condition} ${unit} (difference ${delta}). Treat this run's result as provisional until replicated.`,
    replicationRequested: "Replication requested by the person",
    replicationNotRun: "Replication not run (only on request)",
    checksNotPassed: (names) => `Checks not passed: ${names}`,
    guardrailItem: (metric, value, limit) =>
      value === null
        ? `${metric} not measured (required ${limit})`
        : `${metric} ${value} (required ${limit})`,
    guardrailFailed: (items) => `Guardrail not met: ${items}`,
    separateStates: "Execution, checks, replication and assessment are separate states",
    worktreeDirty: (files) =>
      `The source repository had ${files} uncommitted ${files === 1 ? "change" : "changes"}; the isolated worktree measured only the committed HEAD`,
    changes: (label, followUp, unit) =>
      `Recorded the ${label} run` +
      (followUp !== null
        ? ` · follow-up exploration (new condition) ran automatically: ${followUp} ${unit}`
        : ""),
    comparison: (unit) =>
      `Baseline and condition measured in the same isolated workspace, evaluator and unit (${unit})`,
    wrapUp: "Wrap up here and keep the report",
    wrapUpWhy: "Keeps the current report as the final result without more runs.",
    noBudget: "No budget used",
    wrapUpRisk: "The report keeps the current result without another replication check.",
    replicateRemaining: "Replicate within the remaining budget",
    replicateRemainingWhy:
      "The run went over its reservation or little budget is left. Reruns the same condition with what is left.",
    replicateRemainingRisk: "May stop early on a small budget.",
    reconfigure: "Start a new study with a new budget",
    reconfigureWhy: "The app budget is used up. Raising it needs a new study setup.",
    reconfigureRisk: "Nothing runs until you set it up again.",
    budgetQuestion: "The app budget limit was reached. What next?",
    budgetSummary: (spent, reserved, unit, remaining) =>
      `CPU time ${spent} ms · reserved ${reserved} ${unit}, ${remaining} ${unit} left. Nothing beyond the limit runs without asking.`,
    budgetNext: "Waiting for a budget decision: replicate or wrap up",
    replicate: "Replicate: measure the same condition again",
    replicateWhy:
      "Checks whether the result repeats under the same conditions. Runs only if you choose it.",
    replicateRisk: "Even if it replicates, it does not generalize to new conditions.",
    increaseSamples: (n) => `Higher confidence: re-run with ${n} samples per command`,
    increaseSamplesWhy:
      "The difference was within sample spread or tied. Increasing repetitions helps separate signal from noise.",
    increaseSamplesPowerWhy: (n, percent) =>
      `The difference was within sample spread. If the measured difference and spread hold, ${n} samples per command have an estimated ${percent}% chance of confirming it.`,
    increaseSamplesRisk: "More repetitions use more budget and take longer.",
    wrapUpNegativeWhy:
      "The run showed evidence against the hypothesis. Keep this finding and branch to a new hypothesis.",
    otherTarget: (target) => `New condition: same comparison on ${target}`,
    otherTargetWhy:
      "Compares baseline and condition on another allowed machine. A new condition, not a replication.",
    otherTargetRisk: "Hardware differences may change the values.",
    nextQuestionDone: "The run and automatic checks finished. What next?",
    nextQuestionIncomplete: "The run ended with incomplete results. What next?",
    nextSummary: (passed, total, remaining, unit) =>
      `${passed}/${total} checks passed, ${remaining} ${unit} left. Replication runs only if you choose it.`,
    nextReport: "Waiting for the next decision: replicate, new condition or wrap up",
    placementRule: {
      "fast-result": "Fast result: shortest known estimate, then least busy",
      "throughput-fairness": "Many experiments: most free slots, spread this study",
      "resource-saving": "Resource saving: lowest tier, smallest CPU envelope",
    },
    placementChosen: (rule, target, free, slots, tier, estimate) =>
      `${rule} → ${target} (free slots ${free}/${slots}, tier ${tier}, estimate ${estimate ?? "unknown"})`,
    placementNone: (rule) => `${rule} → no eligible target`,
    placementExcluded: (list) => ` · excluded: ${list}`,
    placementPerson: (target) => `Target chosen by the person: ${target}`,
    refusal: {
      allowed: "not in the allow list",
      runtime: "runtime unavailable",
      data: "data unavailable",
      slots: "slots full",
      cpu: "CPU limit",
      ram: "memory limit",
      wall: "wall-time limit",
      budget: "app budget exhausted",
    },
  };

  return { ko, en };
};

export type StudyCopy = ReturnType<typeof studyCopyTables>["ko"];

const tables = studyCopyTables();

export const studyCopy = (locale: StudyLocale): StudyCopy =>
  locale === "en" ? tables.en : tables.ko;
