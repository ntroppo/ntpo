import { describe, expect, it } from "vite-plus/test";
import { buildStudyInterviewPrompt } from "./studyInterview";
import { extractPlan } from "./StudyFromChat";
import {
  initialSetup,
  parseServerSetupDraft,
  parseSetupDraft,
  serializeSetupDraft,
} from "./setupDraft";

describe("AI interview-first study designer", () => {
  it("builds a Korean interview prompt that asks clarifying multiple-choice questions without exposing tool names", () => {
    const prompt = buildStudyInterviewPrompt({
      topic: "검색이 느린데 인덱스랑 캐싱 중 뭐가 나을지 모르겠어",
      interviewFirst: true,
      inspectRepo: true,
      ko: true,
    });
    expect(prompt).toContain("검색이 느린데 인덱스랑 캐싱 중 뭐가 나을지 모르겠어");
    expect(prompt).toContain("객관식");
    expect(prompt).not.toContain("ntpo_research_study_draft_setup");
  });

  it("builds an English refinement prompt preserving current draft context", () => {
    const prompt = buildStudyInterviewPrompt({
      topic: "Add memory overhead check",
      currentDraft: {
        ...initialSetup,
        hypothesis: "B-tree reduces latency",
        metric: "p95_ms",
        metricUnit: "ms",
        baselineCommand: "node bench.js --scan",
        experimentCommand: "node bench.js --btree",
      },
      interviewFirst: true,
      inspectRepo: false,
      ko: false,
    });
    expect(prompt).toContain("B-tree reduces latency");
    expect(prompt).not.toContain("node bench.js");
    expect(prompt).toContain("Do not inspect project files");
    expect(prompt).toContain("multiple-choice");
    expect(prompt).not.toContain("ntpo_research_study_draft_setup");
  });

  it("adds past lessons to the interview, avoided failures first, and nothing without them", () => {
    const input = { topic: "캐시 크기", interviewFirst: true, inspectRepo: true, ko: true };
    const lesson = {
      id: "1",
      projectKey: "project",
      verdict: "success",
      doNotRetry: false,
      title: "캐시 64MB",
      createdAt: "2026-02-01T00:00:00.000Z",
    } as const;
    const plain = buildStudyInterviewPrompt(input);
    expect(buildStudyInterviewPrompt({ ...input, experimentMemory: [] })).toBe(plain);

    const prompt = buildStudyInterviewPrompt({
      ...input,
      notes: ["마지막 메모"],
      experimentMemory: [
        lesson,
        {
          ...lesson,
          id: "2",
          verdict: "failure",
          doNotRetry: true,
          title: "배치 4배",
          lesson: "메모리가 부족해요",
          serverLabel: "gpu-box",
        },
      ],
    });
    expect(prompt.startsWith(plain)).toBe(true);
    expect(prompt).toContain(
      "- [실패 · 재시도 금지] 배치 4배 / 교훈: 메모리가 부족해요\n- [성공] 캐시 64MB",
    );
    expect(prompt).not.toContain("gpu-box");
    expect(prompt.endsWith("마지막 메모")).toBe(true);
  });

  it("survives a reload with its commands and restores full AI drafts from server workspace state", () => {
    const localJson = serializeSetupDraft({
      ...initialSetup,
      hypothesis: "Index cuts p95",
      baselineCommand: "node bench.js --scan",
      experimentCommand: "node bench.js --btree",
      followUpCommand: "node bench.js --hash",
      aiRationale: "not kept locally",
    });
    expect(localJson).not.toBeNull();
    const reloaded = parseSetupDraft(localJson!);
    expect(reloaded.hypothesis).toBe("Index cuts p95");
    expect(reloaded.baselineCommand).toBe("node bench.js --scan");
    expect(reloaded.experimentCommand).toBe("node bench.js --btree");
    expect(reloaded.followUpCommand).toBe("node bench.js --hash");
    expect(reloaded.aiRationale).toBe("");
    // Drafts saved before commands were kept still load.
    const {
      baselineCommand: _b,
      experimentCommand: _e,
      followUpCommand: _f,
      ...legacy
    } = JSON.parse(localJson!);
    expect(parseSetupDraft(JSON.stringify(legacy)).baselineCommand).toBe("");

    const fromServer = parseServerSetupDraft(
      JSON.stringify({
        hypothesis: "Index cuts p95",
        metric: "p95_ms",
        metricUnit: "ms",
        metricDirection: "lower_is_better",
        baselineCommand: "node bench.js --scan",
        experimentCommand: "node bench.js --btree",
        workspaceMode: "worktree",
        samples: "3",
        aiRationale: "Runs against identical 100k dataset",
        aiAssumptions: ["Warm V8 JIT"],
      }),
    );
    expect(fromServer.baselineCommand).toBe("node bench.js --scan");
    expect(fromServer.experimentCommand).toBe("node bench.js --btree");
    expect(fromServer.samples).toBe("3");
    expect(fromServer.aiRationale).toBe("Runs against identical 100k dataset");
  });

  it("extracts commands, workspace mode, and sample count from structured AI chat replies", () => {
    const extracted = extractPlan(
      [
        "- 질문: 대용량 조회 지연 원인",
        "- 가설: 해시 인덱스가 p95 조회 시간을 50% 이상 줄인다",
        "- 지표: p95_ms",
        "- 단위: ms",
        "- 개선 방향: 낮을수록 좋음",
        "- 기준선 명령: `node scripts/bench.mjs --linear`",
        "- 실험 명령: `node scripts/bench.mjs --hash`",
        "- 작업공간: Git worktree",
        "- 측정 횟수: 5회",
      ].join("\n"),
    );
    expect(extracted).toEqual({
      question: "대용량 조회 지연 원인",
      hypothesis: "해시 인덱스가 p95 조회 시간을 50% 이상 줄인다",
      metric: "p95_ms",
      metricUnit: "ms",
      metricDirection: "lower_is_better",
      baselineCommand: "node scripts/bench.mjs --linear",
      experimentCommand: "node scripts/bench.mjs --hash",
      workspaceMode: "worktree",
      samples: "5",
    });
  });
});

it("keeps user execution settings out of AI changes and ignores blank questions", () => {
  const parsed = parseServerSetupDraft(
    JSON.stringify({
      question: "",
      hypothesis: "Cache avoids I/O",
      metric: "elapsed_ms",
      metricUnit: "ms",
      metricDirection: "lower_is_better",
      baselineCommand: "echo elapsed_ms=3",
      experimentCommand: "echo elapsed_ms=1",
      parent: "",
      reason: "",
      showForm: false,
      budgetCeiling: "1000",
      allowLocal: true,
      allowSsh: false,
      sshHost: "another",
    }),
  );
  expect(parsed).not.toHaveProperty("budgetCeiling");
  expect(parsed).not.toHaveProperty("parent");
  expect(parsed).not.toHaveProperty("allowLocal");
  expect(parsed).not.toHaveProperty("sshHost");
  expect(parsed).not.toHaveProperty("question");
  expect(() => parseServerSetupDraft('{"hypothesis":"unfinished"}')).toThrow();
});

it("keeps explicit command contents intact and ignores ambiguous descriptions", () => {
  expect(extractPlan("**기준선 명령:** `node test '**/*.js'`\n실험 명령: echo **")).toEqual({
    baselineCommand: "node test '**/*.js'",
    experimentCommand: "echo **",
  });
  expect(
    extractPlan(
      "Baseline: old version\nExperiment: cache enabled\nSamples: 1.0\nWorkspace: avoid worktree",
    ),
  ).toEqual({});
});

it("reads a numbered fallback with optional follow-up, rationale and distinct assumptions", () => {
  expect(
    extractPlan(
      "1. **후속 명령(선택):** node warm.mjs\n2. 설계 근거: 같은 조건\n3. 가정: 동일 장비\n4. 가정: 같은 데이터",
    ),
  ).toEqual({
    followUpCommand: "node warm.mjs",
    aiRationale: "같은 조건",
    aiAssumptions: ["동일 장비", "같은 데이터"],
  });
  expect(
    extractPlan(
      "Follow-up command (optional): echo m=3\nRationale: Isolate caching\nAssumption: Warm cache",
    ),
  ).toMatchObject({
    followUpCommand: "echo m=3",
    aiRationale: "Isolate caching",
    aiAssumptions: ["Warm cache"],
  });
});
