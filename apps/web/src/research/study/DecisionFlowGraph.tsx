import type { ProjectId, ResearchStudyEntry, ResearchStudyRun, ResearchStudyState } from "@ntpo/contracts";
import { useState } from "react";
import {
  ArrowRightIcon,
  BookmarkIcon,
  CheckIcon,
  CompassIcon,
  FlaskConicalIcon,
  GitBranchIcon,
  InfoIcon,
  PenLineIcon,
  XIcon,
} from "~/components/solar";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { Textarea } from "~/components/ui/textarea";
import { cn, randomUUID } from "~/lib/utils";
import { useResearch, useResearchAction, useResearchCan } from "../context";
import { ResearchFailureNotice } from "../ui";
import {
  buildDecisionFlow,
  causalChainIds,
  type DecisionFlowNode,
  type DecisionFlowTone,
} from "./decisionFlowModel";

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
    startersKo: [
      "아직 근거가 부족해 결론을 미루고 다른 실험부터 진행해요.",
    ],
    startersEn: [
      "Evidence is still inconclusive; deferring this choice for now.",
    ],
  },
  {
    kind: "finish",
    ko: "마무리",
    en: "Finish",
    startersKo: [
      "가설 검증이 충분히 끝나 이 연구를 마무리해요.",
    ],
    startersEn: [
      "The hypothesis is sufficiently answered; wrapping up this study.",
    ],
  },
];

const toneBorder: Record<DecisionFlowTone, string> = {
  neutral: "border-border/80 bg-card/60",
  info: "border-info/35 bg-info/5",
  success: "border-success/40 bg-success/5",
  warning: "border-warning/40 bg-warning/5",
  destructive: "border-destructive/40 bg-destructive/5",
};

const badgeVariant = (tone: DecisionFlowTone) =>
  tone === "success"
    ? "success"
    : tone === "info"
      ? "info"
      : tone === "warning"
        ? "warning"
        : tone === "destructive"
          ? "error"
          : "secondary";

function nodeIcon(kind: DecisionFlowNode["kind"], tone: DecisionFlowTone) {
  const iconClass =
    tone === "success"
      ? "size-3.5 shrink-0 text-success-foreground"
      : tone === "info"
        ? "size-3.5 shrink-0 text-info-foreground"
        : tone === "warning"
          ? "size-3.5 shrink-0 text-warning-foreground"
          : tone === "destructive"
            ? "size-3.5 shrink-0 text-destructive-foreground"
            : "size-3.5 shrink-0 text-muted-foreground";
  switch (kind) {
    case "hypothesis":
      return <CompassIcon aria-hidden className={iconClass} />;
    case "question":
      return <BookmarkIcon aria-hidden className={iconClass} />;
    case "run":
      return <FlaskConicalIcon aria-hidden className={iconClass} />;
    case "judgment":
      return tone === "success" ? (
        <CheckIcon aria-hidden className={iconClass} />
      ) : tone === "info" ? (
        <GitBranchIcon aria-hidden className={iconClass} />
      ) : (
        <InfoIcon aria-hidden className={iconClass} />
      );
  }
}

const WHOLE_STUDY = "__study__";

export function DecisionFlowGraph({
  projectId,
  state,
  ko,
  onChanged,
  onSelectRun,
}: {
  readonly projectId: ProjectId;
  readonly state: ResearchStudyState;
  readonly ko: boolean;
  readonly onChanged?: ((next: ResearchStudyState) => void) | undefined;
  readonly onSelectRun?: ((run: ResearchStudyRun) => void) | undefined;
}) {
  const { calls } = useResearch();
  const canEdit = useResearchCan("studyEntryAdd");
  const action = useResearchAction();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [recordingKind, setRecordingKind] = useState<RecordKind | null>(null);
  const [draftText, setDraftText] = useState("");
  const [linkedRunChoice, setLinkedRunChoice] = useState<string | null>(null);

  const study = state.study;
  if (!study) return null;

  const graph = buildDecisionFlow(state, ko);
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const activeId = selectedId && byId.has(selectedId) ? selectedId : null;
  const selectedNode = activeId ? (byId.get(activeId) ?? null) : null;
  const chain = causalChainIds(graph, activeId);

  const columnsMap = new Map<number, DecisionFlowNode[]>();
  for (const node of graph.nodes) {
    const bucket = columnsMap.get(node.column) ?? [];
    bucket.push(node);
    columnsMap.set(node.column, bucket);
  }
  const columns = [...columnsMap.entries()].toSorted(([a], [b]) => a - b);

  const runsNewestFirst = state.runs.toSorted((a, b) => b.startedAt - a.startedAt);
  const defaultRunId = selectedNode?.run?.runId ?? runsNewestFirst[0]?.runId ?? WHOLE_STUDY;
  const effectiveRunChoice = linkedRunChoice ?? defaultRunId;
  const activeOption = recordingKind
    ? RECORD_OPTIONS.find((item) => item.kind === recordingKind)
    : undefined;

  const canRecord = Boolean(onChanged && canEdit);

  const openRecorder = (kind: RecordKind) => {
    if (recordingKind === kind) {
      setRecordingKind(null);
      setDraftText("");
      return;
    }
    setRecordingKind(kind);
    setLinkedRunChoice(selectedNode?.run?.runId ?? runsNewestFirst[0]?.runId ?? WHOLE_STUDY);
  };

  const submitDecision = async () => {
    if (!recordingKind || !draftText.trim() || !onChanged || action.pending) return;
    const entryId = randomUUID();
    const runId = effectiveRunChoice !== WHOLE_STUDY ? effectiveRunChoice : undefined;
    const result = await action.run(() =>
      calls.studyEntryAdd({
        projectId,
        studyId: study.studyId,
        entryId,
        kind: recordingKind,
        text: draftText.trim(),
        ...(runId ? { runId } : {}),
      }),
    );
    if (result?.ok) {
      onChanged(result.value);
      setSelectedId(`e:${entryId}`);
      setRecordingKind(null);
      setDraftText("");
      setLinkedRunChoice(null);
    }
  };

  const upstreamNodes = selectedNode
    ? selectedNode.upstreamIds
        .map((id) => byId.get(id))
        .filter((node): node is DecisionFlowNode => node !== undefined)
    : [];
  const downstreamNodes = selectedNode
    ? selectedNode.downstreamIds
        .map((id) => byId.get(id))
        .filter((node): node is DecisionFlowNode => node !== undefined)
    : [];

  return (
    <section
      data-decision-flow
      aria-label={ko ? "결정 흐름도" : "Decision flow"}
      className="min-w-0 space-y-3 rounded-xl border border-border/80 bg-card/50 p-4 tabular-nums"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <GitBranchIcon aria-hidden className="size-4 shrink-0 text-info" />
          <h4 className="text-section font-semibold text-foreground">
            {ko ? "결정 흐름도" : "Decision flow"}
          </h4>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-meta text-muted-foreground">
          <Badge variant="secondary" size="sm">
            {ko ? `결정 ${graph.stats.decisions}` : `${graph.stats.decisions} decisions`}
          </Badge>
          <Badge variant="secondary" size="sm">
            {ko ? `실험 ${graph.stats.runs}` : `${graph.stats.runs} runs`}
          </Badge>
          {graph.stats.recordedJudgments > 0 && (
            <Badge variant="info" size="sm">
              {ko
                ? `기록한 판단 ${graph.stats.recordedJudgments}`
                : `${graph.stats.recordedJudgments} notes`}
            </Badge>
          )}
        </div>
      </div>

      <p className="text-detail text-muted-foreground">
        {ko
          ? "항목을 누르면 원인이 된 결정과 이어진 실험 결과가 함께 강조돼요."
          : "Select any step to trace the decision behind it and the outcome it led to."}
      </p>

      <div className="flex min-w-0 flex-wrap items-stretch gap-x-1.5 gap-y-2.5">
        {columns.map(([colIndex, nodes], idx) => {
          const edgeLabel =
            idx > 0
              ? graph.edges.find((edge) => nodes.some((node) => node.id === edge.to))?.label
              : undefined;
          return (
            <div key={colIndex} className="flex min-w-0 shrink-0 items-center gap-1.5">
              {idx > 0 && (
                <div className="flex shrink-0 flex-col items-center gap-0.5 px-0.5 text-center">
                  <ArrowRightIcon
                    aria-hidden
                    className="size-3.5 text-muted-foreground/70"
                  />
                  {edgeLabel && (
                    <span className="max-w-14 text-2xs leading-tight text-muted-foreground">
                      {edgeLabel}
                    </span>
                  )}
                </div>
              )}
              <div className="flex flex-col justify-center gap-2">
                {nodes.map((node) => {
                  const isSelected = activeId === node.id;
                  const inChain = !activeId || chain.has(node.id);
                  return (
                    <button
                      key={node.id}
                      type="button"
                      data-flow-node={node.kind}
                      {...(node.run ? { "data-flow-run-id": node.run.runId } : {})}
                      aria-pressed={isSelected}
                      onClick={() => setSelectedId((prev) => (prev === node.id ? null : node.id))}
                      className={cn(
                        "flex w-40 cursor-pointer flex-col gap-1.5 rounded-lg border p-2.5 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                        toneBorder[node.tone],
                        isSelected && "border-info/70 ring-2 ring-info/40 ring-inset",
                        !isSelected && activeId && inChain && "border-info/45",
                        !inChain && "opacity-45 hover:opacity-80",
                      )}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="inline-flex items-center gap-1">
                          {nodeIcon(node.kind, node.tone)}
                          <Badge size="sm" variant={badgeVariant(node.tone)}>
                            {node.badge}
                          </Badge>
                        </span>
                      </div>
                      <p className="line-clamp-2 text-reading font-medium leading-snug text-foreground wrap-anywhere">
                        {node.title}
                      </p>
                      {node.subtitle && (
                        <p className="text-2xs leading-snug text-muted-foreground wrap-anywhere">
                          {node.subtitle}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {selectedNode && (
        <div
          data-flow-inspector
          className="space-y-2.5 border-t border-info/35 pt-3 text-detail"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge size="sm" variant={badgeVariant(selectedNode.tone)}>
                  {selectedNode.badge}
                </Badge>
                <span className="font-semibold text-foreground wrap-anywhere">
                  {selectedNode.title}
                </span>
              </div>
              {selectedNode.detail && selectedNode.detail !== selectedNode.title && (
                <p className="text-detail leading-relaxed text-muted-foreground wrap-anywhere">
                  {selectedNode.detail}
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {selectedNode.run && onSelectRun && (
                <Button
                  type="button"
                  size="compact"
                  variant="outline"
                  onClick={() => {
                    if (selectedNode.run) onSelectRun(selectedNode.run);
                  }}
                >
                  {ko ? "이 실행 보기" : "Inspect run"}
                </Button>
              )}
              <Button
                type="button"
                size="icon-sm"
                variant="ghost-muted"
                aria-label={ko ? "선택 해제" : "Clear selection"}
                onClick={() => setSelectedId(null)}
              >
                <XIcon aria-hidden className="size-3.5" />
              </Button>
            </div>
          </div>

          {(upstreamNodes.length > 0 || downstreamNodes.length > 0) && (
            <div className="grid gap-2 border-t border-border/60 pt-2 sm:grid-cols-2">
              <div className="space-y-1">
                <p className="text-2xs font-medium text-muted-foreground">
                  {ko ? "앞선 원인" : "Caused by"}
                </p>
                {upstreamNodes.length > 0 ? (
                  <ul className="space-y-1">
                    {upstreamNodes.map((node) => (
                      <li key={node.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedId(node.id)}
                          className="cursor-pointer text-left text-detail text-foreground underline-offset-2 hover:underline wrap-anywhere"
                        >
                          {node.badge}: {node.title}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-detail text-muted-foreground">
                    {ko ? "시작 가설이에요." : "Root hypothesis."}
                  </p>
                )}
              </div>
              <div className="space-y-1">
                <p className="text-2xs font-medium text-muted-foreground">
                  {ko ? "이어진 결과" : "Led to"}
                </p>
                {downstreamNodes.length > 0 ? (
                  <ul className="space-y-1">
                    {downstreamNodes.map((node) => (
                      <li key={node.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedId(node.id)}
                          className="cursor-pointer text-left text-detail text-foreground underline-offset-2 hover:underline wrap-anywhere"
                        >
                          {node.badge}: {node.title}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-detail text-muted-foreground">
                    {ko ? "아직 기록된 후속 단계가 없어요." : "No follow-up recorded yet."}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {canRecord && (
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
                    <span className="text-2xs text-muted-foreground">
                      {ko ? "연결 실험" : "Run"}
                    </span>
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
                <Button
                  type="submit"
                  size="sm"
                  disabled={!draftText.trim() || action.pending}
                >
                  {ko ? "결정 저장" : "Save decision"}
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
