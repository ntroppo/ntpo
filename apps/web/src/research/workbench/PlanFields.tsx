import { useState, type ReactNode } from "react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import { designFields } from "../../../../../packages/research-workbench-core/src/handoff.ts";
import { tr } from "./translations";

export function PlanFields({
  design,
  edit,
  children,
}: {
  design: Record<string, string>;
  edit: (next: Record<string, string>) => void;
  children?: ReactNode;
}) {
  const [details, show] = useState(false);
  return (
    <>
      <label className="grid min-w-0 gap-2 font-medium">
        {tr("다음 실험에서 무엇을 확인하고 싶나요?")}
        <Textarea
          size="lg"
          rows={4}
          maxLength={10000}
          required
          value={design.question ?? ""}
          onChange={(e) => edit({ ...design, question: e.target.value })}
        />
      </label>
      <section className="min-w-0 space-y-2 border-t border-border/70 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-medium">{tr("계획 요약")}</h3>
          <Button
            variant="ghost-muted"
            size="compact"
            aria-expanded={details}
            onClick={() => show(!details)}
          >
            {details ? tr("세부 항목 닫기") : tr("세부 항목 직접 수정")}
          </Button>
        </div>
        {details ? (
          <div className="grid min-w-0 gap-3">
            {children}
            {Object.entries(designFields).map(([k, label]) => {
              const props = {
                value: design[k] ?? "",
                onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                  edit({ ...design, [k]: e.target.value }),
              };
              return (
                <label key={k} className="grid min-w-0 gap-1">
                  {tr(label)}
                  {["fixed", "protocol", "criterion", "stopOn", "return"].includes(k) ? (
                    <Textarea rows={3} {...props} />
                  ) : (
                    <Input nativeInput {...props} />
                  )}
                </label>
              );
            })}
          </div>
        ) : (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">{tr("비교 대상")}</dt>
            <dd>
              {design.baseline} → {design.candidate} · {design.vary}
            </dd>
            <dt className="text-muted-foreground">{tr("통제 조건")}</dt>
            <dd>{design.fixed}</dd>
            <dt className="text-muted-foreground">{tr("지표 · 판정")}</dt>
            <dd>
              {design.metric} · {design.criterion}
            </dd>
            <dt className="text-muted-foreground">{tr("결과 파일")}</dt>
            <dd>{design.return}</dd>
          </dl>
        )}
      </section>
    </>
  );
}
