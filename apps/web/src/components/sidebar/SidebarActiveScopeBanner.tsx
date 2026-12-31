import { XIcon } from "~/components/solar";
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
