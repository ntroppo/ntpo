import "./ArchiveCard.css";
import { useEffect, useRef, useState } from "react";
import { Button } from "~/components/ui/button";
import { CheckIcon, EllipsisIcon, StarIcon } from "~/components/solar";
import type { ReportPreview } from "../../../../../packages/research-workbench-core/src/model";
import type { Report } from "./archiveLibrary";
import { shortMeasure } from "./tableMeasures";
import { tr } from "./translations";
import { getResearchLocale } from "../i18n";

export type Loaded = ReportPreview | "error";
function Cover({ report, data }: { report: Report; data: ReportPreview | undefined }) {
  const { figure, summary, headings } = data ?? {};
  const tone =
    Array.from(report.project.id).reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0) % 5;
  const values = figure?.points.map((p) => p.value) ?? [];
  const min = Math.min(0, ...values),
    max = Math.max(0, ...values);
  const position = (v: number) => (100 * (v - min)) / (max - min || 1);
  return (
    <span
      aria-hidden
      data-paper={tone}
      data-cover="report-cover"
      className="relative block w-full overflow-hidden rounded-xl bg-foreground/[0.065]"
    >
      <span
        data-cover="sheet"
        className="block overflow-hidden rounded-t-md shadow-md transition-transform duration-200 group-hover:-translate-y-1 group-focus-visible:-translate-y-1 motion-reduce:transition-none"
      >
        <span
          data-cover="running-head"
          className="flex items-center justify-between gap-2 font-medium"
        >
          <span className="truncate">{report.title}</span>
          <span className="shrink-0">{report.date}</span>
        </span>
        <span data-cover="sheet-body" className="block">
          <span data-cover="headline" className="line-clamp-2 font-bold tracking-tight">
            {headings?.[0] || summary || report.title}
          </span>
          {figure ? (
            <span data-cover="series" className="grid">
              <span className="truncate font-semibold">
                {figure.name} {figure.unit}
                {figure.extremes && " · " + tr("최솟값") + " / " + tr("최댓값")}
              </span>
              {figure.points.map(({ label, value }, i) => (
                <span
                  // oxlint-disable-next-line react/no-array-index-key -- Immutable row order distinguishes repeated labels.
                  key={label + ":" + i}
                  data-cover="measure"
                  className="grid items-center"
                >
                  <span className="truncate">{label}</span>
                  <span data-cover="track" className="relative rounded-full bg-current/10">
                    <span
                      data-cover="bar"
                      className="absolute inset-y-0 rounded-full"
                      style={{
                        left: position(Math.min(0, value)) + "%",
                        width: Math.abs(position(value) - position(0)) + "%",
                      }}
                    />
                  </span>
                  <span className="truncate text-right">{shortMeasure(String(value))}</span>
                </span>
              ))}
            </span>
          ) : (
            <span data-cover="preview-contents" className="grid leading-normal">
              {(headings?.length
                ? [summary, ...headings.slice(1)].filter(Boolean)
                : (data?.files ?? [])
              )
                .slice(0, 4)
                .map((title, i) => (
                  <span
                    // oxlint-disable-next-line react/no-array-index-key -- Positions distinguish repeated headings in a version.
                    key={String(title) + i}
                    data-cover="heading"
                    className="truncate border-t border-current/15"
                  >
                    {title}
                  </span>
                ))}
            </span>
          )}
        </span>
      </span>
    </span>
  );
}

function conclusion(data: ReportPreview | undefined) {
  if (data?.summary) {
    const sentence = data.summary.split(/(?<=[.!?。])\s/u)[0] ?? "";
    // Preserve the writer's direction and wording. Never infer a change from two rows.
    const match = sentence.match(
      /^([^%]+?)\s+([+−-]?\d+(?:[.,]\d+)?\s*%p?\s*(?:줄었다|늘었다|증가했다|감소했다|올랐다|내렸다|개선됐다|낮아졌다|높아졌다))[.!]?$/u,
    );
    if (match)
      return (
        <>
          <strong className="me-2 font-semibold text-info">{match[2]}</strong>
          {match[1]}
        </>
      );
    return sentence;
  }
  if (!data?.figure) return data?.headings?.[0];
  const { name, unit, points } = data.figure;
  if (!points?.length) return data.headings?.[0];
  const numbers = points.map((p) => p.value);
  const fmt = new Intl.NumberFormat(getResearchLocale(), { maximumSignificantDigits: 6 });
  return (
    name +
    " · " +
    fmt.format(Math.min(...numbers)) +
    " – " +
    fmt.format(Math.max(...numbers)) +
    " " +
    unit
  );
}
export function ArchiveCard({
  report,
  list,
  star,
  selecting,
  checked,
  preview,
  activate,
  details,
  favorite,
  snippet,
}: {
  report: Report;
  list: boolean;
  star: boolean;
  selecting: boolean;
  checked: boolean;
  preview: (id: string) => Promise<ReportPreview>;
  activate: () => void;
  details: (loaded: Loaded | undefined) => void;
  favorite: () => void;
  snippet: string | undefined;
}) {
  const ref = useRef<HTMLLIElement>(null);
  const [loaded, set] = useState<Loaded>();
  const id = report.project.id;
  // oxlint-disable-next-line ntpo/react-effect-budget -- Fetch only covers near the viewport and ignore completions after filtering or tab changes.
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let live = true;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        void preview(id).then(
          (data) => {
            if (live) set(data);
          },
          () => {
            if (live) set("error");
          },
        );
      },
      { rootMargin: "200px" },
    );
    observer.observe(node);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [id, preview]);
  const data = loaded === "error" ? undefined : loaded;
  const line = snippet || conclusion(data);
  const meta =
    report.date +
    (report.files ? " · " + tr("파일 {n}개").replace("{n}", String(report.files)) : "");
  return (
    <li ref={ref} className={"relative min-w-0 " + (list ? "py-2" : "")}>
      <button
        type="button"
        aria-label={report.title}
        aria-pressed={selecting ? checked : undefined}
        onClick={activate}
        className={
          "group w-full min-w-0 cursor-pointer rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-primary " +
          (list ? "flex items-center gap-4 pe-16" : "block pb-1")
        }
      >
        <span className={list ? "block w-[22%] max-w-36 shrink-0" : "block"}>
          <Cover report={report} data={data} />
        </span>
        <span className={"block min-w-0 flex-1 " + (list ? "" : "mt-2 px-1")}>
          <span className="block truncate text-reading font-medium">{report.title}</span>
          <span className="block truncate text-detail text-muted-foreground">
            {line ||
              (loaded === "error"
                ? tr("미리보기를 불러오지 못했어요.")
                : data?.files?.join(" · ") || " ")}
          </span>
          <time
            dateTime={report.project.updated}
            className={
              "mt-1 block text-meta text-muted-foreground " + (list ? "" : "min-h-6 pe-16")
            }
          >
            {meta}
          </time>
        </span>
        {selecting && (
          <span className="absolute start-2 top-3 grid size-6 place-items-center rounded-md border bg-background">
            {checked && <CheckIcon className="size-4" aria-hidden />}
          </span>
        )}
      </button>
      {!selecting && (
        <div className={"absolute end-0 flex " + (list ? "top-1/2 -translate-y-1/2" : "bottom-0")}>
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={tr("즐겨찾기")}
            aria-pressed={star}
            onClick={favorite}
          >
            <StarIcon aria-hidden className={star ? "fill-current text-foreground" : ""} />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost-muted"
            disabled={!loaded}
            aria-label={tr("보고서 상세")}
            onClick={() => details(loaded)}
          >
            <EllipsisIcon aria-hidden />
          </Button>
        </div>
      )}
    </li>
  );
}
