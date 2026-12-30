import type { ResearchStudyEntry, ResearchStudyState } from "@ntpo/contracts";
import { useState } from "react";
import { PenLineIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { Textarea } from "~/components/ui/textarea";
import { randomUUID } from "~/lib/utils";
import { useResearch, useResearchAction, useResearchCan } from "../context";
import { ResearchFailureNotice } from "../ui";

type RecordKind = Extract<
  ResearchStudyEntry["kind"],
  "keep" | "revise" | "observation" | "defer" | "finish"
>;

const RECORD_OPTIONS: ReadonlyArray<{
  readonly kind: RecordKind;
  readonly ko: string;
  readonly en: string;
  readonly startersKo: ReadonlyArray<string>;
  readonly startersEn: ReadonlyArray<string>;
}> = [
  {
    kind: "keep",
    ko: "채택",
    en: "Keep",
    startersKo: [
      "개선 폭이 충분해 이 조건을 기본값으로 채택해요.",
      "보호 조건을 모두 통과했고 반복 측정에서도 일관되게 좋아졌어요.",
    ],
    startersEn: [
      "The gain is clear and reliable enough to keep as the default.",
      "All guardrails passed and repeated trials stayed consistent.",
    ],
  },
  {
    kind: "revise",
    ko: "수정 · 재실험",
    en: "Revise & rerun",
    startersKo: [
      "표본을 늘려 변동성을 다시 확인해 보려고 해요.",
      "조건 파라미터를 조정해 추가 개선 가능성을 확인해요.",
    ],
    startersEn: [
      "Increasing sample count to double-check variance.",
      "Adjusting parameters to test for further gains.",
    ],
  },
  {
    kind: "observation",
    ko: "관찰 메모",
    en: "Observation",
    startersKo: [
      "첫 실행과 이후 실행의 캐시·워밍업 차이를 메모해 둬요.",
      "지표는 비슷하지만 메모리/안정성 변화가 눈에 띄었어요.",
    ],
    startersEn: [
      "Noting warmup or cache effects between the first and later runs.",
      "Primary metric held steady while secondary behavior shifted.",
    ],
  },
  {
    kind: "defer",
    ko: "보류",
    en: "Defer",
    startersKo: ["아직 근거가 부족해 결론을 미루고 다른 실험부터 진행해요."],
    startersEn: ["Evidence is still inconclusive; deferring this choice for now."],
  },
  {
    kind: "finish",
    ko: "마무리",
    en: "Finish",
    startersKo: ["가설 검증이 충분히 끝나 이 연구를 마무리해요."],
    startersEn: ["The hypothesis is sufficiently answered; wrapping up this study."],
  },
];

const WHOLE_STUDY = "__study__";

export function DecisionRecorder({
  state,
  selectedRunId,
  ko,
  onRecorded,
}: {
  readonly state: ResearchStudyState;
  readonly selectedRunId: string | undefined;
  readonly ko: boolean;
  readonly onRecorded: (next: ResearchStudyState, entryId: string) => void;
}) {
  const { calls } = useResearch();
  const canRecord = useResearchCan("studyEntryAdd");
  const action = useResearchAction();
  const [recordingKind, setRecordingKind] = useState<RecordKind | null>(null);
  const [draftText, setDraftText] = useState("");
  const [linkedRunChoice, setLinkedRunChoice] = useState<string | null>(null);
  const study = state.study;
  if (!canRecord || !study) return null;

  const runsNewestFirst = state.runs.toSorted((a, b) => b.startedAt - a.startedAt);
  const defaultRunId = selectedRunId ?? runsNewestFirst[0]?.runId ?? WHOLE_STUDY;
  const effectiveRunChoice = linkedRunChoice ?? defaultRunId;
  const activeOption = RECORD_OPTIONS.find((item) => item.kind === recordingKind);

  const openRecorder = (kind: RecordKind) => {
    if (recordingKind === kind) {
      setRecordingKind(null);
      setDraftText("");
      return;
    }
    setRecordingKind(kind);
    setLinkedRunChoice(defaultRunId);
  };

  const submitDecision = async () => {
    if (!recordingKind || !draftText.trim() || action.pending) return;
    const entryId = randomUUID();
    const runId = effectiveRunChoice !== WHOLE_STUDY ? effectiveRunChoice : undefined;
    const result = await action.run(() =>
      calls.studyEntryAdd({
        projectId: study.projectId,
        studyId: study.studyId,
        entryId,
        kind: recordingKind,
        text: draftText.trim(),
        ...(runId ? { runId } : {}),
      }),
    );
    if (result?.ok) {
      onRecorded(result.value, entryId);
      setRecordingKind(null);
      setDraftText("");
      setLinkedRunChoice(null);
    }
  };

  return (
    <div className="space-y-2.5 border-t border-border/60 pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-detail font-medium text-muted-foreground">
          <PenLineIcon aria-hidden className="size-3.5" />
          {ko ? "결정과 이유 기록하기" : "Record your decision"}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {RECORD_OPTIONS.map((option) => (
            <Button
              key={option.kind}
              type="button"
              size="compact"
              variant={recordingKind === option.kind ? "secondary" : "outline"}
              aria-pressed={recordingKind === option.kind}
              onClick={() => openRecorder(option.kind)}
            >
              {ko ? option.ko : option.en}
            </Button>
          ))}
        </div>
      </div>

      {recordingKind && activeOption && (
        <form
          className="space-y-2.5 border-t border-border/60 pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submitDecision();
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-foreground">
              {ko ? `${activeOption.ko} 이유 남기기` : `Why ${activeOption.en.toLowerCase()}?`}
            </span>
            {runsNewestFirst.length > 0 && (
              <div className="flex shrink-0 items-center gap-1.5">
                <span className="text-2xs text-muted-foreground">{ko ? "연결 실험" : "Run"}</span>
                <div className="w-40 shrink-0">
                  <ChoiceSelect
                    aria-label={ko ? "연결할 실험" : "Linked run"}
                    value={effectiveRunChoice}
                    options={[
                      ...runsNewestFirst.map((run) => ({
                        value: run.runId,
                        label: run.conditionLabel,
                      })),
                      {
                        value: WHOLE_STUDY,
                        label: ko ? "연구 전체" : "Entire study",
                      },
                    ]}
                    onValueChange={setLinkedRunChoice}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(ko ? activeOption.startersKo : activeOption.startersEn).map((starter) => (
              <button
                key={starter}
                type="button"
                onClick={() => setDraftText(starter)}
                className="cursor-pointer rounded-full border border-border/70 bg-muted/40 px-2.5 py-1 text-left text-2xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                {starter}
              </button>
            ))}
          </div>

          <Textarea
            aria-label={ko ? "결정 이유와 해석" : "Decision rationale and notes"}
            placeholder={
              ko
                ? "어떤 근거로 이렇게 판단했는지 간단히 남겨 주세요."
                : "Briefly note the evidence behind this decision."
            }
            value={draftText}
            maxLength={2000}
            onChange={(event) => setDraftText(event.target.value)}
          />

          <ResearchFailureNotice failure={action.failure} />

          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost-muted"
              disabled={action.pending}
              onClick={() => {
                setRecordingKind(null);
                setDraftText("");
              }}
            >
              {ko ? "취소" : "Cancel"}
            </Button>
            <Button type="submit" size="sm" disabled={!draftText.trim() || action.pending}>
              {ko ? "결정 저장" : "Save decision"}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
