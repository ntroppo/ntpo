import { useId } from "react";

import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Switch } from "~/components/ui/switch";
import { Textarea } from "~/components/ui/textarea";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import type { MemoryFormValues } from "./memoryFormValues";

const LONG_FIELDS = [
  ["hypothesis", "가설", "Hypothesis"],
  ["change", "변경", "Change"],
  ["result", "결과", "Result"],
  ["lesson", "교훈", "Lesson"],
] as const;

export function ExperimentMemoryFields({
  values,
  onChange,
  ko,
}: {
  readonly values: MemoryFormValues;
  readonly onChange: (values: MemoryFormValues) => void;
  readonly ko: boolean;
}) {
  const id = useId();
  const patch = (change: Partial<MemoryFormValues>) => onChange({ ...values, ...change });

  return (
    // "참고하기" looks for a visible composer and must not type into these fields.
    <div data-not-a-composer className="@container/memory-fields grid min-w-0 gap-3">
      <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2">
        <ToggleGroup
          aria-label={ko ? "실험 판정" : "Verdict"}
          value={[values.verdict]}
          onValueChange={([next]) => {
            if (next === "success" || next === "failure" || next === "hold")
              patch({ verdict: next });
          }}
        >
          <Toggle value="success">{ko ? "성공" : "Success"}</Toggle>
          <Toggle value="failure">{ko ? "실패" : "Failure"}</Toggle>
          <Toggle value="hold">{ko ? "보류" : "On hold"}</Toggle>
        </ToggleGroup>
        {values.verdict === "failure" ? (
          <label className="inline-flex items-center gap-2 text-sm">
            {ko ? "재시도 금지" : "Do not retry"}
            <Switch
              size="sm"
              checked={values.doNotRetry}
              onCheckedChange={(doNotRetry) => patch({ doNotRetry })}
            />
          </label>
        ) : null}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-title`}>{ko ? "제목" : "Title"}</Label>
        <Input
          id={`${id}-title`}
          required
          value={values.title}
          placeholder={ko ? "무엇을 시도했는지 적어 주세요" : "What did you try?"}
          onChange={(event) => patch({ title: event.target.value })}
        />
      </div>
      <div className="grid gap-3 @md/memory-fields:grid-cols-2">
        {LONG_FIELDS.map(([field, koLabel, enLabel]) => (
          <div key={field} className="grid min-w-0 gap-1.5">
            <Label htmlFor={`${id}-${field}`}>{ko ? koLabel : enLabel}</Label>
            <Textarea
              id={`${id}-${field}`}
              size="sm"
              rows={2}
              value={values[field]}
              onChange={(event) => patch({ [field]: event.target.value })}
            />
          </div>
        ))}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-server`}>{ko ? "서버 (선택)" : "Server (optional)"}</Label>
        <Input
          id={`${id}-server`}
          value={values.serverLabel}
          onChange={(event) => patch({ serverLabel: event.target.value })}
        />
      </div>
    </div>
  );
}
