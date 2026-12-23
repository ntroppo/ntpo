import type { ResearchMetricDirection } from "@ntpo/contracts";

export interface StudyTemplate {
  readonly id: "latency" | "accuracy" | "memory" | "throughput";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly metric: string;
  readonly metricUnit: string;
  readonly metricDirection: ResearchMetricDirection;
  readonly samples: string;
  readonly baselineCommand: string;
  readonly experimentCommand: string;
}

export const STUDY_TEMPLATES: ReadonlyArray<StudyTemplate> = [
  {
    id: "latency",
    titleKo: "지연시간 · 정확도 보호",
    titleEn: "Latency + accuracy guardrail",
    summaryKo: "p95 지연시간을 줄이면서 정확도 기준을 지키는지 확인해요.",
    summaryEn: "Checks p95 latency reduction while holding an accuracy guardrail.",
    metric: "p95_ms",
    metricUnit: "ms",
    metricDirection: "lower_is_better",
    samples: "5",
    baselineCommand:
      'echo \'NTPO_METRICS_JSON: {"metrics":{"p95_ms":{"value":100,"unit":"ms"},"accuracy":{"value":80.0,"unit":"%"}},"guardrails":{"accuracy":{"op":">=","threshold":79.0}}}\'',
    experimentCommand:
      'echo \'NTPO_METRICS_JSON: {"metrics":{"p95_ms":{"value":76,"unit":"ms"},"accuracy":{"value":79.6,"unit":"%"}},"guardrails":{"accuracy":{"op":">=","threshold":79.0}}}\'',
  },
  {
    id: "accuracy",
    titleKo: "정확도 · 평가 점수",
    titleEn: "Accuracy / eval score",
    summaryKo: "프롬프트나 모델 변경이 평가 정확도를 높이는지 비교해요.",
    summaryEn: "Compares whether a prompt or model change raises eval accuracy.",
    metric: "accuracy",
    metricUnit: "%",
    metricDirection: "higher_is_better",
    samples: "3",
    baselineCommand: "echo accuracy=78.4 %",
    experimentCommand: "echo accuracy=82.1 %",
  },
  {
    id: "memory",
    titleKo: "메모리 사용량",
    titleEn: "Memory footprint",
    summaryKo: "최대 메모리(MB) 사용량이 줄어드는지 반복 측정해요.",
    summaryEn: "Measures whether peak memory footprint (MB) decreases across repeats.",
    metric: "peak_mb",
    metricUnit: "MB",
    metricDirection: "lower_is_better",
    samples: "3",
    baselineCommand: "echo peak_mb=512 MB",
    experimentCommand: "echo peak_mb=384 MB",
  },
  {
    id: "throughput",
    titleKo: "처리량 (QPS)",
    titleEn: "Throughput (QPS)",
    summaryKo: "초당 처리 요청 수가 개선되는지 반복 비교해요.",
    summaryEn: "Compares requests per second across repeated benchmark runs.",
    metric: "req_per_s",
    metricUnit: "req/s",
    metricDirection: "higher_is_better",
    samples: "5",
    baselineCommand: "echo req_per_s=420 req/s",
    experimentCommand: "echo req_per_s=545 req/s",
  },
];
