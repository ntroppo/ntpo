import { useState } from "react";
import type { ScopedThreadRef } from "@ntpo/contracts";
import { useThreadProjection } from "~/state/entities";
import { Button } from "~/components/ui/button";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { useResearchLocale } from "../i18n";
import { StudyDesignPreview } from "./StudyDesignPreview";
import type { initialSetup } from "./setupDraft";

export function extractPlan(text: string) {
  const fields: Partial<typeof initialSetup> = {};
  for (const raw of text.split("\n")) {
    const line = raw.trim().replace(/^[-•#\s]+|^\*\s+|^\d+[.)]\s+/gu, "");
    const separator = line.search(/[:：]/);
    if (separator < 1) continue;
    const label = line.slice(0, separator).replaceAll("**", "").trim().toLowerCase();
    const content = line.slice(separator + 1);
    // Unwrap Markdown around the label or the whole value, never inside shell expressions.
    const rest = line.startsWith("**") && content.startsWith("**") ? content.slice(2) : content;
    const value = rest
      .trim()
      .replace(/^\x60(.+)\x60$/, "$1")
      .trim();
    if (!value || !label) continue;
    if ((label === "질문" || label === "question") && value.length <= 2000) fields.question = value;
    if ((label === "가설" || label === "hypothesis") && value.length <= 500)
      fields.hypothesis = value;
    if ((label === "지표" || label === "측정 기준" || label === "metric") && value.length <= 120)
      fields.metric = value;
    if ((label === "단위" || label === "unit") && value.length <= 40) fields.metricUnit = value;
    if (label === "개선 방향" || label === "direction") {
      if (/^(높을수록 좋음|higher|higher is better|higher_is_better)$/i.test(value))
        fields.metricDirection = "higher_is_better";
      if (/^(낮을수록 좋음|lower|lower is better|lower_is_better)$/i.test(value))
        fields.metricDirection = "lower_is_better";
    }
    if (
      (label === "기준선 명령" || label === "기준 명령" || label === "baseline command") &&
      value.length <= 2000
    ) {
      fields.baselineCommand = value;
    }
    if (
      (label === "실험 명령" || label === "비교 명령" || label === "experiment command") &&
      value.length <= 2000
    ) {
      fields.experimentCommand = value;
    }
    if (
      /^(후속(?: 탐색)? 명령|follow[- ]?up command)(?:\s*\((?:선택|optional)\))?$/.test(label) &&
      value.length <= 2000
    ) {
      fields.followUpCommand = value;
    }
    if (/^(설계 근거|근거|rationale)$/.test(label) && value.length <= 1500)
      fields.aiRationale = value;
    if (
      /^(전제 조건|가정|assumptions?)$/.test(label) &&
      value.length <= 300 &&
      (fields.aiAssumptions?.length ?? 0) < 8
    )
      fields.aiAssumptions = [...(fields.aiAssumptions ?? []), value];
    if (label === "작업공간" || label === "workspace" || label === "workspace mode") {
      if (/^(?:git )?worktree$/i.test(value)) fields.workspaceMode = "worktree";
      else if (/^(project_cwd|project folder|프로젝트(?: 폴더)?)$/i.test(value))
        fields.workspaceMode = "project_cwd";
      else if (/^(sandbox|empty sandbox|(?:빈 )?샌드박스)$/i.test(value))
        fields.workspaceMode = "sandbox";
      else if (/^ssh(?:_remote| remote| 원격)?$/i.test(value)) fields.workspaceMode = "ssh_remote";
    }
    if (label === "측정 횟수" || label === "반복" || label === "samples") {
      const n = /^(1|2|3|5|10)(?:\s*(?:회|×|x|samples?))?$/i.exec(value)?.[1];
      if (n === "1" || n === "2" || n === "3" || n === "5" || n === "10") fields.samples = n;
    }
  }
  return fields;
}
export function StudyFromChat({
  thread,
  patch,
}: {
  thread: ScopedThreadRef;
  patch: (fields: Partial<typeof initialSetup>) => void;
}) {
  const ko = useResearchLocale() === "ko";
  const messages =
    useThreadProjection(thread)
      ?.projection.messages.filter(
        (m) => (m.role === "user" || m.role === "assistant") && m.text.trim(),
      )
      .slice(-24)
      .reverse() ?? [];
  const [selection, choose] = useState("");
  const m = messages.find((m) => m.id === selection) ?? messages[0];
  const [source, apply] = useState("");
  if (!m) return null;
  const fields = extractPlan(m.text);

  return (
    <section className="rounded-md border px-3 py-2 text-sm">
      <h3 className="font-medium">{ko ? "대화에서 가져오기" : "Use a chat message"}</h3>
      <div className="mt-3 grid min-w-0 gap-2">
        <ChoiceSelect
          aria-label={ko ? "원문 선택" : "Source message"}
          value={String(m.id)}
          options={messages.map((message) => ({
            value: String(message.id),
            label:
              (message.role === "assistant" ? "AI" : ko ? "나" : "Me") +
              " · " +
              message.text.slice(0, 44),
          }))}
          onValueChange={choose}
        />
        <pre className="max-h-44 overflow-auto whitespace-pre-wrap wrap-anywhere">{m.text}</pre>
        <p className="text-muted-foreground">
          {ko
            ? "표시된 항목만 교체해요. 원문과 빈 항목은 그대로 유지돼요."
            : "Only listed fields will change. The source and other fields stay intact."}
        </p>
        {Object.keys(fields).length > 0 && <StudyDesignPreview fields={fields} ko={ko} />}
        <div className="flex flex-wrap gap-2">
          {Object.keys(fields).length > 0 && (
            <Button
              type="button"
              size="compact"
              variant="outline"
              onClick={() => {
                patch(fields);
                apply(m.id);
              }}
            >
              {ko ? "표시된 항목 적용" : "Apply listed fields"}
            </Button>
          )}
          {m.text.trim().length <= 500 && (
            <Button
              type="button"
              size="compact"
              variant="ghost-muted"
              onClick={() => {
                patch({ hypothesis: m.text.trim() });
                apply(m.id);
              }}
            >
              {ko ? "원문을 가설로 사용" : "Use as hypothesis"}
            </Button>
          )}
          {m.text.trim().length <= 2000 && (
            <Button
              type="button"
              size="compact"
              variant="ghost-muted"
              onClick={() => {
                patch({ question: m.text.trim() });
                apply(m.id);
              }}
            >
              {ko ? "원문을 질문으로 사용" : "Use as question"}
            </Button>
          )}
        </div>
        {source === m.id && <p role="status">{ko ? "초안에 반영했어요." : "Draft updated."}</p>}
      </div>
    </section>
  );
}
