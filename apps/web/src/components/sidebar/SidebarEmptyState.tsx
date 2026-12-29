import { useGT } from "gt-react";
import { PlusIcon, XIcon } from "~/components/solar";
import { useResearchLocale } from "~/research/i18n";

export function SidebarActiveScopeBanner(props: {
  readonly scopeCount: number;
  readonly scopeName: string | undefined;
  readonly onShowAll: () => void;
}) {
  const ko = useResearchLocale() === "ko";
  if (props.scopeCount === 0) return null;
  const label =
    props.scopeCount > 1
      ? ko
        ? `프로젝트 ${props.scopeCount}개`
        : `${props.scopeCount} projects`
      : (props.scopeName ?? (ko ? "프로젝트" : "Project"));
  return (
    <div className="mb-1 flex items-center justify-between gap-2 px-2 py-1 text-xs">
      <span className="text-sidebar-muted-foreground">{ko ? "대화 필터" : "Filter"}</span>
      <button
        type="button"
        aria-label={ko ? `${label} 필터 해제` : `Clear ${label} filter`}
        onClick={props.onShowAll}
        className="inline-flex min-w-0 cursor-pointer items-center gap-1 rounded-md bg-secondary px-2 py-0.5 text-xs font-medium text-sidebar-foreground transition-colors hover:bg-sidebar-row-hover"
      >
        <span className="truncate">{label}</span>
        <XIcon aria-hidden className="size-3 shrink-0" />
      </button>
    </div>
  );
}

export function SidebarEmptyState(props: {
  hasProjects: boolean;
  scopeCount: number;
  scopeName: string | undefined;
  hasSettled: boolean;
  onAddProject: () => void;
  onShowAll: () => void;
}) {
  const gt = useGT();
  const ko = useResearchLocale() === "ko";
  const buttonClass =
    "inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-sidebar-border px-2.5 py-1 text-2xs font-medium text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground";
  const target =
    props.scopeCount > 1
      ? ko
        ? "선택한 프로젝트"
        : "these projects"
      : (props.scopeName ?? (ko ? "이 프로젝트" : "this project"));
  const scopedEmptyText = ko
    ? props.hasSettled
      ? `${target}에 진행 중인 대화가 없어요`
      : `${target}에 아직 대화가 없어요`
    : `No ${props.hasSettled ? "active threads" : "threads"} in ${target}${props.hasSettled ? "" : " yet"}`;
  return (
    <div className="flex flex-col items-center gap-2 px-2 py-6 text-center text-xs text-muted-foreground/60">
      {!props.hasProjects ? (
        <>
          <span>{gt("No projects yet")}</span>
          <button type="button" onClick={props.onAddProject} className={buttonClass}>
            <PlusIcon className="-mx-0.5 size-3" /> {gt("Add project")}
          </button>
        </>
      ) : props.scopeCount > 0 ? (
        <>
          <span>{scopedEmptyText}</span>
          <button type="button" onClick={props.onShowAll} className={buttonClass}>
            {gt("Show all projects")}
          </button>
        </>
      ) : (
        gt("No threads yet")
      )}
    </div>
  );
}
