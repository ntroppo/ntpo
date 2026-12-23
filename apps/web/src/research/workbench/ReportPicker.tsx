import { getResearchLocale } from "../i18n";
import { formatReportDate } from "../ui";
import { CheckIcon } from "~/components/solar";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import type { Home, Project } from "../../../../../packages/research-workbench-core/src/model";
import { tr } from "./translations";

// Number only reports that would otherwise be indistinguishable in this list and its picker.
export function reportItems(rows: readonly Home[]) {
  const counts = new Map<string, number>();
  const reports = rows.map(({ orbit, project, review, files }) => {
    const date =
      formatReportDate(project.updated, getResearchLocale()) ?? project.updated.slice(0, 10);
    const key = date + project.name;
    const number = (counts.get(key) ?? 0) + 1;
    counts.set(key, number);
    return { orbit, project, review, files, key, number, date };
  });
  return reports.map(({ orbit, project, review, files, key, number, date }) => ({
    orbit,
    project,
    review,
    files,
    date,
    title: (counts.get(key) ?? 0) > 1 ? project.name + " (" + number + ")" : project.name,
  }));
}

export function ReportPicker({
  current,
  reports,
  onSelect,
}: {
  current: Project | undefined;
  reports: ReturnType<typeof reportItems>;
  onSelect: (id: string) => void;
}) {
  const list = tr("전체 보고서") + " · " + reports.length;
  const title =
    reports.find(({ project }) => project.id === current?.id)?.title ?? current?.name ?? list;
  return (
    <Select<string>
      value={current?.id ?? ""}
      onValueChange={(id) => {
        if (id !== null) onSelect(id);
      }}
    >
      <SelectTrigger
        aria-label={tr("검토 프로젝트")}
        aria-description={title}
        title={title}
        size="compact"
        className="w-auto min-w-0 max-w-52"
      >
        <SelectValue>
          {() =>
            current ? (
              <>
                <span className="@lg/reports:hidden">{tr("보고서")}</span>
                <span className="hidden @lg/reports:inline">{title}</span>
              </>
            ) : (
              list
            )
          }
        </SelectValue>
      </SelectTrigger>
      <SelectPopup
        alignItemWithTrigger={false}
        className="max-w-[min(24rem,var(--available-width))]"
      >
        <SelectItem value="">{list}</SelectItem>
        {reports.map(({ project, title, date, review }) => (
          <SelectItem key={project.id} value={project.id} label={title}>
            <span className="flex items-center gap-2">
              <span className="min-w-0 flex-1 wrap-anywhere break-keep">
                {project.sample && tr("[예제]") + " "}
                {title}
                <span className="block text-detail text-muted-foreground">
                  <time dateTime={project.updated}>{date}</time>
                  {review > 0 && " · " + tr("확인") + " " + review}
                </span>
              </span>
              {current?.id === project.id && <CheckIcon aria-hidden className="size-3.5" />}
            </span>
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}
