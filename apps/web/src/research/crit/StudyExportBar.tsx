import { useId, useState } from "react";
import type { EnvironmentId, ResearchStudyRun, StudyView } from "@ntpo/contracts";
import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "~/components/ui/menu";
import {
  ChevronDownIcon,
  CopyIcon,
  DownloadIcon,
  FileCodeIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
} from "~/components/solar";
import { writeTextToClipboard } from "~/hooks/useCopyToClipboard";
import {
  buildStandaloneHtmlReport,
  buildStudyChartSvg,
  buildStudyCsv,
  buildStudyLatexTable,
  downloadBlob,
  printHtmlReport,
} from "./studyReportExport";
import { useExperimentLog } from "../memory/useExperimentLog";
import { pinnedVisualsFor, usePinnedVisualsStore } from "../study/pinnedVisualsStore";
import type { SecondaryMetricView } from "../study/studyStats";

function slugify(question: string): string {
  const clean = question
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 48);
  return clean || "ntpo-study-report";
}

type ExportStatus =
  | "html"
  | "print"
  | "print-failed"
  | "svg"
  | "csv"
  | "md"
  | "latex"
  | "copy-failed";

export function StudyExportBar({
  view,
  runs,
  secondaryMetrics,
  lowerIsBetter,
  markdown,
  environmentId,
  projectKey,
  ko,
}: {
  readonly view: StudyView;
  readonly runs: ReadonlyArray<ResearchStudyRun>;
  readonly secondaryMetrics: ReadonlyArray<SecondaryMetricView>;
  readonly lowerIsBetter?: boolean | undefined;
  readonly markdown?: string | undefined;
  /** Where the experiment log is kept. Defaults to the surrounding research views' server. */
  readonly environmentId?: EnvironmentId | undefined;
  /** Adds this project's pinned visuals to the HTML and PDF report, and offers its experiment log. */
  readonly projectKey?: string | undefined;
  readonly ko: boolean;
}) {
  const [status, setStatus] = useState<ExportStatus | "">("");
  // The log also covers other studies, so a shared report carries it only on request.
  const [includeProjectLog, setIncludeProjectLog] = useState(false);
  const htmlHintId = useId();
  const pins = usePinnedVisualsStore((state) => state.items);
  const log = useExperimentLog({ environmentId, projectId: projectKey });
  const projectMemories = log.entries;

  const flash = (next: ExportStatus) => {
    setStatus(next);
    window.setTimeout(
      () => setStatus((prev) => (prev === next ? "" : prev)),
      next.endsWith("failed") ? 6000 : 2200,
    );
  };

  const copy = (text: string, done: ExportStatus) =>
    void writeTextToClipboard(text).then(
      () => flash(done),
      () => flash("copy-failed"),
    );

  const baseName = slugify(view.material.question);
  const chartSvg = buildStudyChartSvg({ view, runs, lowerIsBetter, ko });

  const reportHtml = () =>
    buildStandaloneHtmlReport({
      view,
      runs,
      secondaryMetrics,
      lowerIsBetter,
      pinnedVisuals: projectKey === undefined ? [] : pinnedVisualsFor(pins, projectKey),
      decisionEntries: includeProjectLog ? projectMemories : [],
      ko,
    });

  const exportHtml = () => {
    downloadBlob(reportHtml(), `${baseName}.html`, "text/html;charset=utf-8");
    flash("html");
  };

  const printReport = () => {
    const html = reportHtml();
    flash("print");
    printHtmlReport(html, () => flash("print-failed"));
  };

  const exportSvg = () => {
    if (!chartSvg) return;
    downloadBlob(chartSvg, `${baseName}-chart.svg`, "image/svg+xml;charset=utf-8");
    flash("svg");
  };

  const exportCsv = () => {
    const csv = buildStudyCsv({ view, runs, secondaryMetrics });
    // Without the byte-order mark Excel reads Korean labels in the system code page.
    downloadBlob("\uFEFF" + csv, `${baseName}.csv`, "text/csv;charset=utf-8");
    flash("csv");
  };

  const copyMarkdown = () => {
    const text =
      markdown?.trim() ||
      [
        `# ${view.material.question}`,
        "",
        view.material.interpretation,
        "",
        view.material.limitation,
      ].join("\n");
    copy(text, "md");
  };

  const copyLatex = () => {
    const tex = buildStudyLatexTable({ view, secondaryMetrics, ko });
    copy(tex, "latex");
  };

  const failure =
    status === "print-failed"
      ? ko
        ? "인쇄 창을 열지 못했어요. HTML 보고서를 저장해서 인쇄해 주세요."
        : "Could not open the print dialog. Save the HTML report and print that."
      : status === "copy-failed"
        ? ko
          ? "클립보드에 복사하지 못했어요."
          : "Could not copy to the clipboard."
        : null;

  const exportSaved = status === "html" || status === "svg" || status === "csv";
  const copySaved = status === "md" || status === "latex";

  return (
    <div
      role="group"
      aria-label={ko ? "보고서 내보내기" : "Export report"}
      className="flex flex-wrap items-center gap-1.5"
    >
      <Button type="button" size="sm" variant="outline" onClick={printReport}>
        {status === "print"
          ? ko
            ? "인쇄 준비됨"
            : "Print ready"
          : ko
            ? "인쇄 / PDF"
            : "Print / PDF"}
      </Button>
      <Menu>
        <MenuTrigger render={<Button type="button" size="sm" variant="outline" />}>
          <DownloadIcon aria-hidden className="size-3.5" />
          <span>{exportSaved ? (ko ? "저장됨" : "Saved") : ko ? "내보내기" : "Export"}</span>
          <ChevronDownIcon aria-hidden className="size-3.5 opacity-70" />
        </MenuTrigger>
        <MenuPopup align="end">
          <MenuItem onClick={exportHtml} aria-describedby={htmlHintId}>
            <FileTextIcon aria-hidden />
            {ko ? "HTML 보고서" : "HTML report"}
            <span
              id={htmlHintId}
              aria-hidden
              className="ms-auto ps-3 text-meta text-muted-foreground"
            >
              {ko ? "공유용 파일" : "File to share"}
            </span>
          </MenuItem>
          {chartSvg && (
            <MenuItem onClick={exportSvg}>
              <FileCodeIcon aria-hidden />
              {ko ? "SVG 차트" : "SVG chart"}
            </MenuItem>
          )}
          <MenuItem onClick={exportCsv}>
            <FileSpreadsheetIcon aria-hidden />
            {ko ? "CSV 데이터" : "CSV data"}
          </MenuItem>
          {projectMemories.length > 0 ? (
            <>
              <MenuSeparator />
              <MenuCheckboxItem
                variant="switch"
                checked={includeProjectLog}
                onCheckedChange={setIncludeProjectLog}
              >
                {ko
                  ? `프로젝트 실험 기록 포함 (${projectMemories.length}건)`
                  : `Include project log (${projectMemories.length})`}
              </MenuCheckboxItem>
            </>
          ) : log.readFailed ? (
            <>
              <MenuSeparator />
              <MenuItem closeOnClick={false} onClick={() => void log.reload()}>
                {ko
                  ? "프로젝트 실험 기록을 불러오지 못했어요 · 다시 시도"
                  : "Could not load the project log · Try again"}
              </MenuItem>
            </>
          ) : null}
        </MenuPopup>
      </Menu>
      <Menu>
        <MenuTrigger render={<Button type="button" size="sm" variant="ghost" />}>
          <CopyIcon aria-hidden className="size-3.5" />
          <span>{copySaved ? (ko ? "복사됨" : "Copied") : ko ? "복사" : "Copy"}</span>
          <ChevronDownIcon aria-hidden className="size-3.5 opacity-70" />
        </MenuTrigger>
        <MenuPopup align="end">
          <MenuItem onClick={copyMarkdown}>{ko ? "Markdown 복사" : "Copy Markdown"}</MenuItem>
          <MenuItem onClick={copyLatex}>{ko ? "LaTeX 표" : "Copy LaTeX"}</MenuItem>
        </MenuPopup>
      </Menu>
      {failure && (
        <span role="alert" className="text-meta text-destructive-foreground">
          {failure}
        </span>
      )}
      <span role="status" aria-live="polite" className="sr-only">
        {status === "html"
          ? ko
            ? "HTML 보고서를 저장했어요."
            : "HTML report saved."
          : status === "print"
            ? ko
              ? "인쇄 창을 열었어요."
              : "Print dialog opened."
            : status === "svg"
              ? ko
                ? "SVG 차트를 저장했어요."
                : "SVG chart saved."
              : status === "csv"
                ? ko
                  ? "CSV 데이터를 저장했어요."
                  : "CSV data saved."
                : status === "md"
                  ? ko
                    ? "Markdown을 복사했어요."
                    : "Markdown copied."
                  : status === "latex"
                    ? ko
                      ? "LaTeX 표를 복사했어요."
                      : "LaTeX table copied."
                    : ""}
      </span>
    </div>
  );
}
