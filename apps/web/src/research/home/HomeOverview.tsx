import { SelectionIndicator } from "~/components/ui/SelectionIndicator";
import { ResearchEnvironmentProvider } from "../context";
import { StudyStageMiniFlow } from "../board/StudyStageFlow";
import {
  ActivityIcon,
  ArchiveIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  FileSearchIcon,
  FolderIcon,
  ListChecksIcon,
  MessageSquareIcon,
  PinIcon,
  SearchIcon,
  ServerIcon,
  XIcon,
} from "~/components/solar";
import { Button } from "~/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "~/components/ui/menu";
import type { ScopedThreadRef } from "@ntpo/contracts";
import { copyAction, rowMenu } from "~/workspaceContextMenu";
import { cn } from "~/lib/utils";
import { useResearchLocale, useResearchText, type ResearchMessages } from "../i18n";
import {
  studyDetails,
  type StudyTask,
  type HomeTask,
  type TaskGroup,
  type TaskFilter,
} from "./homeTasks";
import type { HomeStudy } from "./useHomeStudies";
import { studyMenu } from "./studyMenu";

type Scope = { value: string; label: string; detail: string };
type Labels = Record<TaskGroup | "current", string>;

export function HomeOverview({
  rows,
  choices,
  scope,
  onScope,
  search,
  onSearch,
  filter,
  onFilter,
  archive,
  onArchive,
  labels,
  reset,
}: {
  rows: HomeTask[];
  choices: Scope[];
  scope: Scope | undefined;
  onScope: (value: string) => void;
  search: string;
  onSearch: (value: string) => void;
  filter: TaskFilter;
  onFilter: (value: TaskFilter) => void;
  archive: boolean;
  onArchive: () => void;
  labels: Labels;
  reset: () => void;
}) {
  const ko = useResearchLocale() === "ko";
  const counts = {
    all: rows.length,
    action: rows.filter((task) => task.group === "action").length,
    live: rows.filter((task) => task.live).length,
  };
  const caption = { all: ko ? "전체" : "All", action: labels.action, live: labels.live };
  return (
    <header className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h2 className="text-section font-semibold tracking-tight">
          {archive ? (ko ? "보관함" : "Archive") : labels.current}
        </h2>
        <div className="flex w-full min-w-0 items-center gap-2 @min-[38rem]/home:w-auto">
          {choices.length > 1 && (
            <Menu>
              <MenuTrigger
                aria-label={ko ? "작업 범위" : "Task scope"}
                render={
                  <Button
                    size="compact"
                    variant={scope ? "secondary" : "ghost-muted"}
                    className="group min-w-0 max-w-[35%] @min-[38rem]/home:max-w-40"
                  />
                }
              >
                <span className="truncate">
                  {scope?.label ?? (ko ? "모든 프로젝트" : "All projects")}
                </span>
                <ChevronDownIcon
                  aria-hidden
                  className="size-3.5 group-data-popup-open:rotate-180"
                />
              </MenuTrigger>
              <MenuPopup align="start" className="w-64 max-w-[90vw]">
                <MenuGroup>
                  <MenuGroupLabel>
                    {ko ? "장비 및 프로젝트" : "Machines and projects"}
                  </MenuGroupLabel>
                  <MenuRadioGroup value={scope?.value ?? ""} onValueChange={onScope}>
                    <MenuRadioItem selectionStyle="check" value="" closeOnClick>
                      {ko ? "전체 작업" : "All tasks"}
                    </MenuRadioItem>
                    {choices.map((c) => (
                      <MenuRadioItem
                        selectionStyle="check"
                        closeOnClick
                        label={c.label}
                        key={c.value}
                        value={c.value}
                      >
                        <span className="min-w-0 wrap-anywhere">
                          {c.label}
                          <span className="block text-sm text-muted-foreground">{c.detail}</span>
                        </span>
                      </MenuRadioItem>
                    ))}
                  </MenuRadioGroup>
                </MenuGroup>
              </MenuPopup>
            </Menu>
          )}
          <InputGroup className="min-w-0 flex-1 @min-[38rem]/home:w-56 @min-[38rem]/home:flex-none">
            <InputGroupAddon>
              <SearchIcon aria-hidden className="size-4 text-muted-foreground" />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              aria-label={ko ? "작업 검색" : "Search tasks"}
              placeholder={ko ? "작업 검색" : "Search tasks"}
              value={search}
              onChange={(e) => onSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && search) {
                  e.preventDefault();
                  e.stopPropagation();
                  onSearch("");
                }
              }}
            />
            {search && (
              <InputGroupAddon align="inline-end">
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  aria-label={ko ? "검색어 지우기" : "Clear search"}
                  onClick={() => onSearch("")}
                >
                  <XIcon aria-hidden />
                </Button>
              </InputGroupAddon>
            )}
          </InputGroup>
          <Button
            size="compact"
            variant={archive ? "secondary" : "ghost-muted"}
            aria-pressed={archive}
            onClick={onArchive}
          >
            <ArchiveIcon aria-hidden />
            {archive ? (ko ? "전체로" : "Back") : ko ? "보관함" : "Archive"}
          </Button>
        </div>
      </div>
      <div
        role="group"
        aria-label={ko ? "작업 상태" : "Task status"}
        className="selection-track flex flex-wrap items-center gap-x-5 border-b"
      >
        <SelectionIndicator kind="line" />
        {(["all", "action", "live"] as const).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => onFilter(key)}
            className="inline-flex cursor-pointer items-center gap-2 border-b-2 border-transparent py-2.5 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:text-foreground"
          >
            {caption[key]}{" "}
            <span
              className={cn(
                "rounded-sm bg-muted px-1.5 text-meta font-semibold leading-5 tabular-nums",
                counts[key] > 0 && key === "action" && "bg-warning/10 text-warning-foreground",
                counts[key] > 0 && key === "live" && "bg-info/10 text-info-foreground",
              )}
            >
              {counts[key]}
            </span>
          </button>
        ))}
      </div>
      {counts[filter] === 0 && (
        <div className="flex flex-wrap items-center justify-center gap-3 py-5 text-sm text-muted-foreground">
          <p role="status">
            {search || scope
              ? ko
                ? "조건에 맞는 작업이 없어요."
                : "No matching tasks."
              : filter === "action"
                ? ko
                  ? "검토할 작업이 없어요."
                  : "Nothing needs review."
                : filter === "live"
                  ? ko
                    ? "진행 중인 작업이 없어요."
                    : "No work in progress."
                  : archive
                    ? ko
                      ? "보관함이 비어 있어요."
                      : "Your archive is empty."
                    : ko
                      ? "표시할 작업이 없어요."
                      : "No tasks to show."}
          </p>
          {(search || scope || filter !== "all") && (
            <Button size="compact" variant="outline" onClick={reset}>
              {ko ? "필터 초기화" : "Reset filters"}
            </Button>
          )}
        </div>
      )}
    </header>
  );
}

type OpenStudy = (row: HomeStudy, run?: string, panel?: "decisions" | "evidence") => void;
type OpenChat = (ref: ScopedThreadRef) => void;

export const chatLabels = {
  approval: ["승인 요청", "Approval required"],
  reply: ["답변 대기", "Awaiting reply"],
  plan: ["계획 검토", "Review plan"],
  delegated: ["하위 작업 확인", "Check delegated task"],
  queued: ["실행 대기", "Queued"],
  background: ["백그라운드 작업 중", "Working in background"],
  running: ["AI 작업 중", "AI working"],
} as const;

function studyLabel(task: StudyTask, section: TaskGroup, text: ResearchMessages, ko: boolean) {
  const { active, status, row } = task;
  if (section === "live")
    return active ? text.studyRunStatus[active.status] : text.studyStatus.running;
  if (status === "review") return ko ? "결과 검토" : "Review results";
  const question = row.state.questions.find((q) => q.status === "open");
  if (question) return text.studyQuestionKind[question.kind];
  if (status === "unknown") return text.studyRunStatus.unknown;
  if (status === "paused" || status === "declined" || status === "completed")
    return text.studyStatus[status];
  return ko ? "결정 대기" : "Decision pending";
}

function describeTask(
  task: HomeTask,
  section: TaskGroup,
  text: ResearchMessages,
  ko: boolean,
  open: OpenStudy,
  openChat: OpenChat,
) {
  if (task.kind === "chat") {
    const visit = () => openChat(task.ref);
    const action = ko ? "대화 열기" : "Open chat";
    return {
      Icon: MessageSquareIcon,
      study: null,
      label: chatLabels[task.status][ko ? 0 : 1],
      machine: task.host,
      time: task.updatedAt,
      action,
      visit,
      menu: rowMenu(task.title, [
        { icon: "message-square", label: action, run: visit },
        copyAction(ko ? "제목 복사" : "Copy title", task.title),
      ]),
    };
  }
  const { row, active, matched, status } = task;
  const details = studyDetails(task, section, ko);
  const question = row.state.questions.find((q) => q.status === "open");
  const Icon =
    section === "live"
      ? ActivityIcon
      : section !== "action"
        ? CircleCheckIcon
        : status === "review"
          ? FileSearchIcon
          : status === "unknown"
            ? CircleAlertIcon
            : ListChecksIcon;
  return {
    study: { ...details, active, matched },
    action: details.action,
    machine: details.machine,
    Icon,
    label: studyLabel(task, section, text, ko),
    time: section === "live" ? active?.startedAt : (question?.updatedAt ?? task.updatedAt),
    menu: studyMenu(row, ko, (id, tab) => open(row, id, tab)),
    visit: () => open(row, details.run?.runId, details.panel),
  };
}

export function HomeTaskSection({
  section,
  rows,
  labels,
  compact,
  busy,
  open,
  openChat,
}: {
  section: TaskGroup;
  rows: HomeTask[];
  labels: Labels;
  compact: boolean;
  busy: boolean;
  open: OpenStudy;
  openChat: OpenChat;
}) {
  const ko = useResearchLocale() === "ko";
  const text = useResearchText();
  if (!rows.length) return null;
  return (
    <section aria-label={labels[section]} className="min-w-0">
      {section === "past" || section === "other" ? (
        <h3 className="mb-2 text-section font-semibold">
          {labels[section]}{" "}
          <span className="ml-1 text-sm text-muted-foreground">{rows.length}</span>
        </h3>
      ) : null}
      <div className="divide-y divide-border/60">
        {rows.map((task) => {
          const { Icon, label, action, machine, time, study, menu, visit } = describeTask(
            task,
            section,
            text,
            ko,
            open,
            openChat,
          );
          const { detail, measurement, active, matched, secondary } = study ?? {};
          return (
            <button
              type="button"
              key={task.id}
              disabled={busy}
              {...menu}
              onClick={visit}
              className={cn(
                "group flex w-full cursor-pointer items-center gap-3 rounded-md px-2 text-left outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-wait",
                compact ? "py-2" : "py-4",
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground",
                      section === "action" && "text-warning-foreground",
                      section === "live" && "text-info-foreground",
                    )}
                  >
                    <Icon aria-hidden className="size-4" />
                    {label}
                  </span>
                  <span
                    className={cn(
                      "min-w-0 flex-1 basis-56 font-medium leading-6 break-keep wrap-anywhere",
                      compact ? "line-clamp-1 text-sm" : "line-clamp-2 text-base",
                    )}
                  >
                    {task.pinned && (
                      <PinIcon
                        aria-label={ko ? "고정됨" : "Pinned"}
                        className="mr-1 inline size-3.5"
                      />
                    )}
                    {task.title}
                  </span>
                </span>
                {!compact && task.kind === "study" && (
                  <ResearchEnvironmentProvider environmentId={task.row.project.environmentId}>
                    <StudyStageMiniFlow state={task.row.state} />
                  </ResearchEnvironmentProvider>
                )}
                {!compact && (detail || measurement) && (
                  <span className="mt-1 line-clamp-2 text-sm leading-relaxed text-foreground/85 break-keep wrap-anywhere">
                    {measurement && (
                      <span className="mr-2 font-medium text-foreground tabular-nums">
                        {measurement}
                      </span>
                    )}
                    {detail && <span>{detail}</span>}
                  </span>
                )}
                {matched && (
                  <span className="mt-1 block truncate text-sm text-info-foreground">
                    {[matched.targetId, matched.runId].filter(Boolean).join(" · ")}
                  </span>
                )}
                {secondary && active && (
                  <span className="mt-1 block truncate text-sm text-info-foreground">
                    {text.studyRunStatus[active.status]} · {secondary}
                  </span>
                )}
                <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm leading-5 text-muted-foreground">
                  <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
                    <FolderIcon aria-hidden className="size-3.5 shrink-0" />
                    <span className="truncate">{task.project.title}</span>
                  </span>
                  {machine && (
                    <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
                      <ServerIcon aria-hidden className="size-3.5 shrink-0" />
                      <span className="truncate">{machine}</span>
                    </span>
                  )}
                  {time ? (
                    <time className="tabular-nums" dateTime={new Date(time).toISOString()}>
                      {new Date(time).toLocaleString(ko ? "ko-KR" : "en-US", {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                  ) : null}
                </span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1.5 text-sm text-muted-foreground group-hover:text-foreground">
                <span className="sr-only @min-[30rem]/home:not-sr-only">{action}</span>
                <ArrowRightIcon aria-hidden className="size-4" />
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
