import type {
  ResearchCoordinatorMode,
  ResearchPlacementPolicy,
  ResearchStudyState,
} from "@ntpo/contracts";
import { useState, type ReactNode } from "react";
import { ChevronDownIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "~/components/ui/collapsible";
import { useResearchCan } from "../context";
import { useResearchLocale, useResearchText } from "../i18n";

export function SettingsSection({ title, children }: { title: string; children: ReactNode }) {
  // Fetch extras on first open, then retain local choices while the section is folded.
  const [visited, setVisited] = useState(false);
  return (
    <div className="min-w-0 border-t border-border/70">
      <Collapsible
        onOpenChange={(open) => {
          if (open) setVisited(true);
        }}
      >
        <CollapsibleTrigger className="group flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-1 text-sm font-medium hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
          {title}
          <ChevronDownIcon
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground group-data-panel-open:rotate-180"
          />
        </CollapsibleTrigger>
        <CollapsiblePanel animate={false} keepMounted={visited}>
          <div className="min-w-0 space-y-3 pb-4">{children}</div>
        </CollapsiblePanel>
      </Collapsible>
    </div>
  );
}

export function ExecutionSettings({
  state,
  pending,
  onPolicy,
  onCoordinator,
  onSync,
}: {
  state: ResearchStudyState;
  pending: boolean;
  onPolicy: (next: ResearchPlacementPolicy) => Promise<void>;
  onCoordinator: (next: ResearchCoordinatorMode) => Promise<void>;
  onSync: () => Promise<void>;
}) {
  const text = useResearchText();
  const ko = useResearchLocale() === "ko";
  const canChangePolicy = useResearchCan("studyPolicySet");
  const canChangeCoordinator = useResearchCan("studyCoordinatorSet");
  const canSync = useResearchCan("studyTick");
  const { study, coordinator } = state;
  if (!study) return null;
  const ssh = state.targets.some((t) => t.mode === "ssh" && t.allowed);
  const unknown = state.runs.some((r) => r.status === "unknown");
  const warning = unknown
    ? ko
      ? "장비에서 작업이 계속되는지 확인할 수 없어요."
      : "Could not confirm whether the work is still running."
    : coordinator.mode === "ssh" && !ssh
      ? ko
        ? "SSH 조정기를 사용할 수 있는 장비가 없어요."
        : "No allowed machine is available for SSH coordination."
      : null;
  const policyOptions = [
    { value: "fast-result", label: text.studyPolicyFastResult },
    { value: "throughput-fairness", label: text.studyPolicyThroughputFairness },
    { value: "resource-saving", label: text.studyPolicyResourceSaving },
  ] as const;
  const coordinatorOptions = [
    { value: "local", label: text.studyCoordinatorLocal },
    { value: "ssh", label: text.studyCoordinatorSsh, disabled: !ssh },
    { value: "absent", label: text.studyCoordinatorAbsent },
  ] as const;

  return (
    <section className="min-w-0 space-y-3 px-1 pb-4 text-sm leading-relaxed wrap-anywhere break-keep">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold">{ko ? "실행 설정" : "Execution settings"}</h3>
        <Button
          variant="ghost-muted"
          size="sm"
          disabled={pending || !canSync}
          onClick={() => void onSync()}
        >
          {text.studyTick}
        </Button>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] items-center gap-x-3 gap-y-2 [&_[data-slot=select-trigger]]:min-h-9 [&_[data-slot=select-trigger]]:text-sm">
        <span>{text.studyPolicyLabel}</span>
        <ChoiceSelect
          aria-label={text.studyPolicyLabel}
          value={study.policy}
          options={policyOptions}
          disabled={pending || !canChangePolicy}
          onValueChange={(next) => void onPolicy(next)}
        />
        <span>{text.studyCoordinatorLabel}</span>
        <ChoiceSelect
          aria-label={text.studyCoordinatorLabel}
          value={study.coordinatorMode}
          options={coordinatorOptions}
          disabled={pending || !canChangeCoordinator}
          onValueChange={(next) => void onCoordinator(next)}
        />
      </div>
      <p
        role={warning ? "alert" : "status"}
        data-coordinator-status={coordinator.status}
        className={warning ? "text-warning-foreground" : "text-muted-foreground"}
      >
        {warning ?? text.studyCoordinatorStatus[coordinator.status]}
      </p>
    </section>
  );
}
