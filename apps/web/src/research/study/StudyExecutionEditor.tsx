import type { EnvironmentId, ResearchBudgetUnit, ResearchWorkspaceMode } from "@ntpo/contracts";
import { useId, useState, type ReactNode } from "react";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import { useResearchText } from "../i18n";
import { DisclosureSummary } from "../ui";
import { StudyHosts } from "./StudyHosts";
import { StudyGuardrailHelper } from "./StudyGuardrailHelper";
import { STUDY_TEMPLATES } from "./studyTemplates";
import type { initialSetup } from "./setupDraft";

type Draft = typeof initialSetup;

function Field(props: { label: string; id: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-1.5">
      <label htmlFor={props.id} className="font-medium">
        {props.label}
      </label>
      {props.children}
      {props.hint && <p className="text-meta text-muted-foreground">{props.hint}</p>}
    </div>
  );
}

const workspaceNote = (mode: ResearchWorkspaceMode, ko: boolean) =>
  ({
    worktree: ko
      ? "커밋된 HEAD를 분리된 사본에 꺼내 측정해요. 커밋하지 않은 변경은 빠져요."
      : "Measures the committed HEAD in an isolated copy. Uncommitted edits are left out.",
    project_cwd: ko
      ? "프로젝트 원본 폴더에서 바로 실행해 커밋하지 않은 변경까지 측정해요."
      : "Runs in your original project folder, so uncommitted edits are measured too.",
    sandbox: ko
      ? "빈 임시 폴더에서 실행해요. 프로젝트 파일은 없어요."
      : "Runs in an empty temporary folder without project files.",
    ssh_remote: ko
      ? "SSH 장비의 원격 작업 폴더에서 실행해요."
      : "Runs in a remote folder on the SSH machine.",
  })[mode];

export function StudyExecutionEditor({
  draft,
  patch,
  busy,
  source,
  ko,
}: {
  draft: Draft;
  patch: (values: Partial<Draft>) => void;
  busy: boolean;
  source: EnvironmentId | undefined;
  ko: boolean;
}) {
  const text = useResearchText();
  const id = useId();
  // Typing "1" on the way to "12" must not round-trip through the 1-20 clamp.
  const [samplesText, setSamplesText] = useState<string | null>(null);
  const commitSamples = () => {
    const value = Math.round(Number(samplesText));
    if (samplesText !== null && Number.isFinite(value))
      patch({ samples: String(Math.min(20, Math.max(1, value))) });
    setSamplesText(null);
  };
  const workspaceOptions = [
    { value: "worktree", label: ko ? "분리된 프로젝트 사본 (HEAD)" : "Isolated copy (HEAD)" },
    { value: "project_cwd", label: ko ? "프로젝트 원본 폴더" : "Original project folder" },
    { value: "sandbox", label: ko ? "빈 임시 폴더" : "Empty temporary folder" },
    { value: "ssh_remote", label: ko ? "SSH 원격 폴더" : "SSH remote folder" },
  ] as const satisfies ReadonlyArray<{ value: ResearchWorkspaceMode; label: string }>;
  const unitOptions = [
    { value: "cpu_ms", label: ko ? "CPU 시간 (ms)" : "CPU time (ms)" },
    { value: "usd_micros", label: "USD (micro)" },
    { value: "eur_micros", label: "EUR (micro)" },
  ] as const satisfies ReadonlyArray<{ value: ResearchBudgetUnit; label: string }>;
  const commands = [
    ["baselineCommand", text.studyBaselineCommandLabel],
    ["experimentCommand", text.studyExperimentCommandLabel],
    ["followUpCommand", text.studyFollowUpCommandLabel],
  ] as const;
  return (
    <details className="min-w-0 text-sm">
      <DisclosureSummary>{ko ? "실행 세부 설정" : "Execution details"}</DisclosureSummary>
      <fieldset disabled={busy} className="mt-3 grid min-w-0 gap-5">
        <div
          role="group"
          aria-label={ko ? "빠른 시작 템플릿" : "Quickstart templates"}
          className="grid gap-2"
        >
          <p className="font-medium">{ko ? "빠른 시작 템플릿" : "Quickstart templates"}</p>
          <div className="flex flex-wrap gap-1.5">
            {STUDY_TEMPLATES.map((tpl) => (
              <Button
                key={tpl.id}
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  patch({
                    metric: tpl.metric,
                    metricUnit: tpl.metricUnit,
                    metricDirection: tpl.metricDirection,
                    samples: tpl.samples,
                    baselineCommand: tpl.baselineCommand,
                    experimentCommand: tpl.experimentCommand,
                  })
                }
              >
                {ko ? tpl.titleKo : tpl.titleEn}
              </Button>
            ))}
          </div>
          <p className="text-meta text-muted-foreground">
            {ko
              ? "템플릿을 누르면 지표, 측정 횟수, 예시 명령이 채워져요."
              : "Pick a template to fill the metric, sample count, and starter commands."}
          </p>
        </div>
        {commands.map(([key, label]) => (
          <Field
            key={key}
            id={id + key}
            label={label}
            hint={
              key === "baselineCommand"
                ? ko
                  ? "지표는 `이름=숫자`로 출력하거나 $NTPO_METRICS_FILE에 기록해 주세요."
                  : "Print the metric as `name=number` or write it to $NTPO_METRICS_FILE."
                : undefined
            }
          >
            <Textarea
              id={id + key}
              rows={2}
              maxLength={2000}
              spellCheck={false}
              value={draft[key]}
              onChange={(event) => patch({ [key]: event.target.value })}
            />
          </Field>
        ))}
        <StudyGuardrailHelper draft={draft} patch={patch} busy={busy} ko={ko} />
        <div className="grid min-w-0 gap-4 sm:grid-cols-3">
          <Field
            id={id + "samples"}
            label={ko ? "명령당 측정 횟수" : "Samples per command"}
            hint={ko ? "1~20회" : "1 to 20"}
          >
            <Input
              id={id + "samples"}
              type="number"
              inputMode="numeric"
              min={1}
              max={20}
              value={samplesText ?? draft.samples}
              onChange={(event) => setSamplesText(event.target.value)}
              onBlur={commitSamples}
            />
          </Field>
          <Field id={id + "budget"} label={text.studyBudgetCeilingLabel}>
            <Input
              id={id + "budget"}
              inputMode="numeric"
              maxLength={16}
              value={draft.budgetCeiling}
              onChange={(event) => patch({ budgetCeiling: event.target.value.trim() })}
            />
          </Field>
          <Field id={id + "unit"} label={text.studyBudgetUnitLabel}>
            <ChoiceSelect
              id={id + "unit"}
              aria-label={text.studyBudgetUnitLabel}
              value={draft.budgetUnit}
              options={unitOptions}
              disabled={busy}
              onValueChange={(budgetUnit) => patch({ budgetUnit })}
            />
          </Field>
        </div>
        <Field
          id={id + "workspace"}
          label={ko ? "작업 위치" : "Working directory"}
          hint={workspaceNote(draft.workspaceMode, ko)}
        >
          <ChoiceSelect
            id={id + "workspace"}
            aria-label={ko ? "작업 위치" : "Working directory"}
            value={draft.workspaceMode}
            options={workspaceOptions}
            disabled={busy}
            onValueChange={(workspaceMode) => patch({ workspaceMode })}
          />
        </Field>
        <div role="group" aria-label={ko ? "실행 장비" : "Target machines"} className="grid gap-2">
          <p className="font-medium">{ko ? "실행 장비" : "Target machines"}</p>
          <label className="flex min-h-10 items-center gap-2.5">
            <Checkbox
              checked={draft.allowLocal}
              disabled={busy}
              onCheckedChange={(allowLocal) => patch({ allowLocal })}
            />
            {text.studyTargetLocal}
          </label>
          <label className="flex min-h-10 items-center gap-2.5">
            <Checkbox
              checked={draft.allowSsh}
              disabled={busy}
              onCheckedChange={(allowSsh) => patch({ allowSsh })}
            />
            {ko ? "SSH 장비" : "SSH machines"}
          </label>
          {draft.allowSsh && (
            <div className="grid gap-2">
              <Input
                aria-label={text.studySshHostLabel}
                placeholder={text.studySshHostLabel}
                value={draft.sshHost}
                maxLength={1000}
                onChange={(event) => patch({ sshHost: event.target.value })}
              />
              <StudyHosts
                ko={ko}
                source={source}
                value={draft.sshHost}
                change={(sshHost) => patch({ sshHost })}
                customConfig={!!draft.sshConfigFile.trim()}
                sshConfigFile={draft.sshConfigFile}
                remoteCoordinator={draft.coordinatorMode === "ssh"}
              />
            </div>
          )}
        </div>
      </fieldset>
    </details>
  );
}
