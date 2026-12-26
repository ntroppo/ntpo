import {
  type ExperimentMemoryEntry,
  formatExperimentMemoryPromptBlock,
} from "../memory/experimentMemoryModel";
import { initialSetup } from "./setupDraft";

export function buildStudyInterviewPrompt(input: {
  readonly topic: string;
  readonly currentDraft?: Partial<typeof initialSetup>;
  readonly interviewFirst: boolean;
  readonly inspectRepo: boolean;
  readonly ko: boolean;
  readonly notes?: readonly string[] | undefined;
  readonly experimentMemory?: ReadonlyArray<ExperimentMemoryEntry> | undefined;
}): string {
  const { ko, currentDraft, inspectRepo, interviewFirst } = input;
  const topic = input.topic.trim() || currentDraft?.hypothesis?.trim() || "";
  const lines = [
    topic,
    "",
    ko
      ? "실험은 실행하지 말고 연구 설계 초안을 작성해 주세요."
      : "Draft a study without running experiments.",
    ...(inspectRepo
      ? [
          ko
            ? "연구 메모리 검색이 허용되면 관련된 지난 실험 결과와 확정한 결정만 찾아 프로젝트 이름과 [result:ID] 또는 [decision:ID]로 인용해 주세요. 기록을 원격 작업에 보내지 마세요."
            : "When research memory search is available, cite relevant past results and locked decisions by project and [result:ID] or [decision:ID]. Keep records out of remote jobs.",
        ]
      : []),
    inspectRepo
      ? ko
        ? "프로젝트에서 측정 방법을 찾아 주세요."
        : "Look for a measurement method in this project."
      : ko
        ? "프로젝트 파일을 열지 말고 대화 내용만 사용해 주세요."
        : "Do not inspect project files. Use only this conversation.",
    interviewFirst
      ? ko
        ? "모호한 점만 한 번에 하나씩 객관식으로 물어봐 주세요."
        : "Ask one multiple-choice question at a time about unclear details."
      : ko
        ? "확인된 사실과 가정을 구분해 주세요."
        : "Separate facts from assumptions.",
  ];
  // Prompts can persist in the composer and leave the computer when sent.
  if (currentDraft?.hypothesis?.trim() && currentDraft.hypothesis.trim() !== topic) {
    lines.push("", (ko ? "내 가설 · " : "My hypothesis · ") + currentDraft.hypothesis.trim());
  }
  if (
    currentDraft?.hypothesis &&
    currentDraft.metric &&
    (currentDraft.metric !== initialSetup.metric ||
      (currentDraft.baselineCommand && currentDraft.experimentCommand))
  ) {
    lines.push(
      [currentDraft.metric, currentDraft.metricUnit, currentDraft.metricDirection]
        .filter(Boolean)
        .join(" · "),
    );
  }
  const memory = formatExperimentMemoryPromptBlock(input.experimentMemory ?? [], ko);
  if (memory) lines.push("", memory);
  if (input.notes?.length) lines.push("", ...input.notes);
  return lines.join("\n");
}
