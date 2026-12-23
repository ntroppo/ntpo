import type { StudyInterviewOutput } from "@ntpo/contracts";

export const questionReply: StudyInterviewOutput = {
  status: "question",
  understood: "응답 속도 차이를 확인하고 싶어 하세요.",
  refinedHypothesis: "",
  clarified: [],
  question: {
    focus: "성공 기준",
    prompt: "응답 속도를 어떤 기준으로 비교할까요?",
    reason: "평균과 꼬리 지연은 해석이 달라져요.",
    options: [
      { id: "1", title: "p95 응답 시간", detail: "느린 요청 위주 확인", recommended: true },
      { id: "2", title: "평균 응답 시간", detail: "전체 평균 확인", recommended: false },
    ],
  },
  handoffPrompt: "",
};

export const readyReply: StudyInterviewOutput = {
  status: "ready",
  understood: "p95 기준으로 캐시 효과를 검증해요.",
  refinedHypothesis: "캐시 적용 시 p95 응답 시간이 20% 이상 줄어든다.",
  clarified: [{ label: "성공 기준", value: "p95 응답 시간" }],
  question: { focus: "", prompt: "", reason: "", options: [] },
  handoffPrompt:
    "가설: 캐시 적용 시 p95 응답 시간이 20% 이상 줄어든다.\n- 성공 기준: p95 응답 시간",
};
