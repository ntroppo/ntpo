import type { HomeStudy } from "~/research/home/useHomeStudies";
import { useResearchText } from "~/research/i18n";

import { ArrowRightIcon, CpuIcon } from "../solar";
import { Button } from "../ui/button";
import { FleetPhasePill, FleetStatusText } from "./FleetTopologyNodes";
import { experimentWorkPhase } from "./fleetTopologyModel";
import { isRunning, type FleetExperiment } from "./groupFleetExperiments";

/** One study run in its server's card. */
export function FleetRunRow({
  experiment,
  ko,
  showOutput,
  opening,
  onOpen,
}: {
  readonly experiment: FleetExperiment;
  readonly ko: boolean;
  readonly showOutput: boolean;
  readonly opening: boolean;
  readonly onOpen: (study: HomeStudy, runId: string) => void;
}) {
  const { studyRunStatus } = useResearchText();
  const { study, run } = experiment;
  const project = study.project.title;
  const phase = experimentWorkPhase(experiment);
  const failed = run.status === "failed";
  // A run whose machine went silent is not known to be running.
  const lost = run.status === "unknown" || (run.status === "running" && !isRunning(experiment));
  const status = studyRunStatus[lost ? "unknown" : run.status];
  const explained = failed || lost || run.status === "never_started";
  return (
    <div className="flex items-start gap-2.5 px-4 py-2.5">
      <CpuIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
        <div className="min-w-48 flex-1">
          <p className="text-sm wrap-anywhere break-keep">
            {study.state.study?.hypothesis || project}
          </p>
          <p className="mt-0.5 flex flex-wrap gap-x-2 text-meta text-muted-foreground">
            <span className="wrap-anywhere">{project}</span>
            <span className="wrap-anywhere">{run.conditionLabel}</span>
            {explained ? (
              <span className={failed ? "text-destructive-foreground" : "text-foreground"}>
                {status}
              </span>
            ) : null}
          </p>
          {showOutput && (run.stdoutTail || run.stderrTail || run.workspace) ? (
            <details className="mt-1 text-meta">
              <summary className="w-fit cursor-pointer rounded-sm text-muted-foreground outline-hidden hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                {ko ? "실행 경로와 출력" : "Workspace and output"}
              </summary>
              <p className="mt-1 break-all">
                {run.workspace} · {run.runId}
              </p>
              {run.stdoutTail && (
                <pre className="max-h-32 overflow-auto whitespace-pre-wrap wrap-anywhere">
                  stdout · {run.stdoutTail}
                </pre>
              )}
              {run.stderrTail && (
                <pre className="max-h-32 overflow-auto whitespace-pre-wrap wrap-anywhere">
                  stderr · {run.stderrTail}
                </pre>
              )}
            </details>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {phase === null ? (
            <FleetStatusText label={status} />
          ) : (
            <FleetPhasePill phase={phase} ko={ko} />
          )}
          <Button
            size="compact"
            variant="ghost-muted"
            aria-label={(ko ? "작업 열기 " : "Open study ") + project + " " + run.conditionLabel}
            disabled={opening}
            onClick={() => onOpen(study, run.runId)}
          >
            {ko ? "작업 열기" : "Open study"}
            <ArrowRightIcon aria-hidden className="size-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
