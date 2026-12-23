import { useEffect, useRef, useState } from "react";
import type {
  ResearchLiveProgress,
  ResearchMetricDirection,
  ResearchStudyRun,
  ScopedThreadRef,
} from "@ntpo/contracts";
import { CheckIcon, MonitorIcon } from "~/components/solar";
import { ProgressBar } from "~/components/micro/progress";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { confirmedRunning } from "../home/studyActivity";
import { useResearchLocale, useResearchText } from "../i18n";
import { LiveMeasurements } from "./LiveMeasurements";

/** Estimates remaining wall time in the current step from completed sample pace. */
export function estimateRemainingMs(
  stepElapsedMs: number,
  completedSamples: number,
  totalSamples: number,
): { perSampleMs: number; remainingMs: number } | null {
  if (
    !Number.isFinite(stepElapsedMs) ||
    stepElapsedMs <= 0 ||
    !Number.isFinite(completedSamples) ||
    !Number.isFinite(totalSamples) ||
    completedSamples <= 0 ||
    completedSamples >= totalSamples
  )
    return null;
  const perSampleMs = stepElapsedMs / completedSamples;
  return { perSampleMs, remainingMs: perSampleMs * (totalSamples - completedSamples) };
}

/** Formats milliseconds into a compact human-readable duration. */
export function formatCompactDuration(ms: number, ko: boolean): string {
  if (!Number.isFinite(ms) || ms < 1000) return ko ? "<1초" : "<1s";
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return ko ? `${totalSec}초` : `${totalSec}s`;
  const totalMin = Math.floor(totalSec / 60);
  const remSec = totalSec % 60;
  if (totalMin < 60) {
    if (remSec === 0) return ko ? `${totalMin}분` : `${totalMin}m`;
    return ko ? `${totalMin}분 ${remSec}초` : `${totalMin}m ${remSec}s`;
  }
  const hours = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  if (remMin === 0) return ko ? `${hours}시간` : `${hours}h`;
  return ko ? `${hours}시간 ${remMin}분` : `${hours}h ${remMin}m`;
}

function Elapsed({ elapsed }: { elapsed: number }) {
  const [duration, tick] = useState(elapsed);
  // oxlint-disable-next-line ntpo/react-effect-budget -- Only a mounted active step needs the one-second clock.
  useEffect(() => {
    const anchor = performance.now();
    const timer = window.setInterval(() => tick(elapsed + performance.now() - anchor), 1000);
    return () => window.clearInterval(timer);
  }, [elapsed]);
  const seconds = Math.floor(duration / 1000);
  return (
    <span className="tabular-nums">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </span>
  );
}

function conditionName(label: string, ko: boolean) {
  switch (label) {
    case "standard":
    case "primary-condition":
      return ko ? "표준 실행" : "Standard run";
    case "minimal":
    case "lightweight-check":
      return ko ? "최소 점검" : "Quick check";
    case "secondary-target-condition":
      return ko ? "다른 장비에서 비교" : "Alternate machine";
    case "extended-exploration":
      return ko ? "확장 탐색" : "Extended exploration";
    default:
      return label;
  }
}

function RunProgress({
  progress,
  hasFollowUp,
  ko,
}: {
  progress: ResearchLiveProgress;
  hasFollowUp: boolean;
  ko: boolean;
}) {
  const follow = progress.hasFollowUp ?? (hasFollowUp || progress.currentStep === 3);
  const names = [
    ko ? "기준선 측정" : "Baseline",
    ko ? "실험 조건" : "Experiment",
    ...(follow ? [ko ? "후속 탐색" : "Follow-up"] : []),
    ko ? "판정 · 보고서" : "Review & report",
  ];
  const step = progress.reviewing ? names.length : progress.currentStep;
  const eta =
    !progress.reviewing && progress.stepElapsedMs != null
      ? estimateRemainingMs(
          progress.stepElapsedMs,
          progress.completedSamples,
          progress.totalSamples,
        )
      : null;
  return (
    <div className="grid gap-3">
      <ol className="grid auto-cols-fr grid-flow-col gap-1.5 text-center text-detail">
        {names.map((label, index) => {
          const active = step === index + 1;
          const done = step > index + 1;
          return (
            <li
              key={label}
              aria-current={active ? "step" : undefined}
              className="grid grid-rows-[1fr_auto] gap-2 text-muted-foreground aria-[current=step]:font-semibold aria-[current=step]:text-info-foreground"
            >
              <span className="flex items-center justify-center gap-1">
                {done && <CheckIcon className="size-3.5 shrink-0" aria-hidden />}
                {label}
              </span>
              {active && !progress.reviewing ? (
                <ProgressBar
                  label={ko ? "샘플 진행률" : "Sample progress"}
                  max={progress.totalSamples}
                  value={progress.completedSamples}
                />
              ) : (
                <span
                  aria-hidden
                  className={`h-1.5 rounded-full ${done ? "bg-info" : "bg-muted-foreground/20"}`}
                />
              )}
            </li>
          );
        })}
      </ol>
      {!progress.reviewing && (
        <div className="flex flex-wrap justify-between gap-2 text-detail text-muted-foreground tabular-nums">
          <span>
            {ko ? "완료한 샘플" : "Completed samples"}{" "}
            <strong className="font-medium text-foreground">
              {progress.completedSamples} / {progress.totalSamples}
            </strong>
          </span>
          {progress.stepElapsedMs != null && (
            <span>
              {ko ? "단계 경과" : "Step time"}{" "}
              <Elapsed key={step + "-" + progress.stepElapsedMs} elapsed={progress.stepElapsedMs} />
            </span>
          )}
          {eta && (
            <span data-run-eta className="w-full text-meta text-muted-foreground">
              {ko
                ? `예상 남은 시간 ~${formatCompactDuration(eta.remainingMs, true)} (샘플당 ~${formatCompactDuration(eta.perSampleMs, true)})`
                : `Est. remaining ~${formatCompactDuration(eta.remainingMs, false)} (~${formatCompactDuration(eta.perSampleMs, false)}/sample)`}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function StopRun({ subject, request }: { subject: string; request: () => void }) {
  const ko = useResearchLocale() === "ko";
  const text = useResearchText();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const armed = useRef(false);
  const show = (next: boolean) => {
    armed.current = next;
    setOpen(next);
  };
  const submit = () => {
    if (!armed.current || !trigger.current) return;
    show(false);
    request();
  };
  const label = ko ? "중지 요청" : text.studyRunCancel;
  return (
    <>
      <Button
        ref={trigger}
        size="sm"
        variant="ghost-muted"
        onClick={() => show(true)}
        aria-label={text.studyRunCancel}
        aria-haspopup="dialog"
      >
        {ko ? "중지" : "Stop"}
      </Button>
      <AlertDialog open={open} onOpenChange={show}>
        <AlertDialogPopup initialFocus={cancel} finalFocus={trigger} className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>{ko ? "중지할까요?" : "Stop this run?"}</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="mb-1 block font-medium text-foreground">{subject}</span>
              {ko
                ? "요청 후 실제로 멈추기까지 시간이 걸릴 수 있어요."
                : "The run may take a moment to stop after you request it."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button ref={cancel} size="lg" variant="outline" />}>
              {ko ? "취소" : "Cancel"}
            </AlertDialogClose>
            <Button size="lg" variant="destructive" onClick={submit}>
              {label}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}

export function LiveRunMonitor({
  run,
  hypothesis,
  metric,
  machine,
  thread,
  direction,
  hasFollowUp,
  unit,
  onCancel,
}: {
  run: ResearchStudyRun;
  hypothesis?: string | undefined;
  metric: string;
  machine: string | undefined;
  thread?: ScopedThreadRef | undefined;
  direction: ResearchMetricDirection;
  hasFollowUp: boolean;
  unit: string;
  onCancel: (() => void) | null;
}) {
  const ko = useResearchLocale() === "ko";
  const text = useResearchText();
  const running = confirmedRunning(run);
  const progress = running ? run.liveProgress : undefined;
  const status = run.status === "running" && !running ? "unknown" : run.status;
  const transport = run.transportState && text.studyTransport[run.transportState];
  const target = machine ?? (run.targetMode === "ssh" ? run.targetId : null);
  const condition = conditionName(run.conditionLabel, ko);
  const canStop =
    run.finishedAt == null &&
    (run.status === "queued" || run.status === "running" || run.status === "unknown");
  return (
    <section
      data-run-id={run.runId}
      data-run-status={run.status}
      className="grid min-w-0 gap-5 text-sm wrap-anywhere"
    >
      <div className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          {target && (
            <span className="flex min-w-0 items-center gap-1.5 font-medium">
              <MonitorIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              {target}
            </span>
          )}
          <span
            className={target ? "text-detail text-muted-foreground" : "text-sm text-secondary-ink"}
          >
            {condition}
          </span>
        </div>
        {onCancel && canStop && (
          <StopRun
            key={run.runId}
            subject={target ? `${target} · ${condition}` : condition}
            request={onCancel}
          />
        )}
      </div>
      {progress ? (
        <>
          <RunProgress progress={progress} hasFollowUp={hasFollowUp} ko={ko} />
          <LiveMeasurements
            key={run.runId}
            run={run}
            hypothesis={hypothesis}
            progress={progress}
            metric={metric}
            unit={unit}
            direction={direction}
            thread={thread}
            ko={ko}
          />
        </>
      ) : (
        <p role="status" className="text-muted-foreground">
          {text.studyRunStatus[status]}
          {transport && status !== "running" && " · " + transport}
          {run.transportDetail && " · " + run.transportDetail}
        </p>
      )}
    </section>
  );
}
