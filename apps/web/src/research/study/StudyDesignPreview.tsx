import { metricLabel } from "../i18n";
import type { initialSetup } from "./setupDraft";

export function StudyDesignPreview({
  fields,
  ko,
}: {
  fields: Partial<typeof initialSetup>;
  ko: boolean;
}) {
  const modes = {
    worktree: ko ? "분리된 프로젝트 사본" : "Isolated project copy",
    project_cwd: ko ? "프로젝트 폴더" : "Project folder",
    ssh_remote: ko ? "SSH 원격" : "SSH remote",
    sandbox: ko ? "빈 샌드박스" : "Empty sandbox",
  };
  const direction =
    fields.metricDirection === "lower_is_better"
      ? ko
        ? "낮을수록 좋음"
        : "Lower is better"
      : ko
        ? "높을수록 좋음"
        : "Higher is better";
  const rows = [
    [ko ? "처음 질문" : "Question", fields.question],
    [ko ? "가설" : "Hypothesis", fields.hypothesis],
    [
      ko ? "측정 기준" : "Metric",
      [
        fields.metric && metricLabel(fields.metric, ko),
        fields.metricUnit,
        fields.metricDirection && direction,
      ]
        .filter(Boolean)
        .join(" · "),
    ],
    [
      ko ? "실행 환경" : "Workspace",
      [
        fields.workspaceMode && modes[fields.workspaceMode],
        fields.samples &&
          (ko ? "명령당 " + fields.samples + "회" : fields.samples + " per command"),
      ]
        .filter(Boolean)
        .join(" · "),
    ],
    [ko ? "설계 근거" : "Rationale", fields.aiRationale],
    [ko ? "가정" : "Assumptions", fields.aiAssumptions?.join("\n")],
  ] as const;
  return (
    <dl className="grid min-w-0 gap-2 text-sm leading-relaxed wrap-anywhere">
      {rows.map(
        ([label, value]) =>
          value && (
            <div
              key={label}
              className="grid min-w-0 gap-1 @md/study:grid-cols-[6rem_minmax(0,1fr)]"
            >
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0 whitespace-pre-wrap select-text">{value}</dd>
            </div>
          ),
      )}
    </dl>
  );
}
