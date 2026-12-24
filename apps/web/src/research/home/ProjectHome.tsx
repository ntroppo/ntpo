import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import type { EnvironmentProject } from "@ntpo/client-runtime/state/models";
import { Button } from "~/components/ui/button";
import { Tooltip, TooltipTrigger, TooltipPopup } from "~/components/ui/tooltip";
import ntpoMark from "../../../../../assets/prod/app-icon.icon/Assets/text.svg?url";
import { ArrowUpRightIcon, ChevronDownIcon, FileTextIcon, FolderIcon } from "~/components/solar";
import { useProjects } from "~/state/entities";
import type { Link } from "../../../../../packages/research-workbench-core/src/loop";
import { useResearchLocale } from "../i18n";
import { label } from "../loop/ResearchLoopBar";
import { summary } from "../workbench/OrbitDeck";
import type { WatchCandidate } from "../../../../../packages/research-workbench-core/src/model";
import { watchBytes, watchTitle } from "../workbench/useLocalWatch";
import { invoke, message } from "../workbench/client";
import { useReviews, reloadReviews } from "../workbench/directory";
import { tr } from "../workbench/translations";
import type { ChatTask } from "./homeTasks";
import { homeProjectKey } from "./homeProject";
import type { UnifiedOrbit as Orbit } from "./mergeOrbits";

type Row = {
  key: string;
  kind: "orbit" | "chat" | "watch";
  title: string;
  text: string;
  time: number;
  todo: boolean;
  action: { label: string; run: () => void };
  secondary?: { label: string; run: () => void } | undefined;
};
type Group = { key: string; title: string; rows: Row[] };

function orbitStatus(orbit: Orbit, ko: boolean) {
  const { intervention, lastSummary, companion } = orbit;
  if (orbit.execution && intervention?.kind === "next_round_decision" && !ko) {
    return tr("연구 방향 결정 필요") + " · " + intervention.count;
  }
  const status = intervention?.headline || lastSummary;
  const text = status ? summary(status) : label(orbit);
  return companion?.orbitState === "running" ? text + " · " + tr("확인 당시 실행 중") : text;
}

function HomeRow({
  row,
  onKeyDown,
}: {
  row: Row;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}) {
  const statusId = useId();
  if (row.kind === "watch") {
    return (
      <li data-review="watch-card" data-todo className="flex min-w-0 items-center gap-4 py-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
          <p className="truncate text-reading text-muted-foreground">{row.title}</p>
          <p className="min-w-0 truncate text-sm font-medium text-foreground">{row.text}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {row.secondary && (
            <Button variant="ghost" size="sm" onClick={row.secondary.run}>
              {row.secondary.label}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            data-home-target
            data-review="orbit-action"
            aria-label={row.title + " · " + row.action.label}
            onClick={row.action.run}
            onKeyDown={onKeyDown}
          >
            {row.action.label}
          </Button>
        </div>
      </li>
    );
  }
  return (
    <li
      data-review={row.kind === "chat" ? "chat-card" : "orbit-card"}
      data-todo={row.todo || undefined}
      className="flex min-w-0 flex-wrap items-center gap-x-2"
    >
      <button
        type="button"
        data-home-target
        data-review={row.kind === "chat" ? "chat-action" : "orbit-action"}
        aria-label={row.title + " · " + row.action.label}
        aria-describedby={statusId}
        onClick={row.action.run}
        onKeyDown={onKeyDown}
        className="min-w-0 flex-1 basis-44 cursor-pointer space-y-0.5 rounded-md px-2 py-2.5 text-left wrap-anywhere outline-none hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span className="line-clamp-2 text-reading font-medium leading-snug text-foreground">
          {row.title}
        </span>
        <span id={statusId} className="block text-detail text-muted-foreground">
          {row.text}
        </span>
      </button>
      {row.secondary && (
        <Button variant="ghost" size="sm" onClick={row.secondary.run}>
          {row.secondary.label}
        </Button>
      )}
    </li>
  );
}

/** Home: what needs the person, grouped by the project it belongs to, newest record last. */
export function ProjectHome({
  watches,
  previewWatch,
  orbits,
  entries,
  chats,
  composer,
  shortcuts,
  resumeReport,
  tools,
  emptyAction,
  go,
}: {
  watches: ReadonlyMap<string, WatchCandidate>;
  previewWatch: (id: string, fingerprint: string) => void;
  orbits: readonly Orbit[];
  entries: readonly { project: EnvironmentProject }[];
  chats: readonly (Pick<ChatTask, "id" | "project" | "title" | "group" | "updatedAt"> & {
    open: () => void;
    statusLabel: string;
  })[];
  composer: ReactNode;
  shortcuts?: ReactNode;
  resumeReport?: ((projectId: string) => void) | undefined;
  tools?: ReactNode;
  emptyAction?: ReactNode;
  go: (o: Orbit, target: Link) => void;
}) {
  const ko = useResearchLocale() === "ko";
  const projects = useProjects();
  const reviews = useReviews();
  const [expanded, setExpanded] = useState(false);
  const [error, warn] = useState("");
  async function dismiss(candidate: WatchCandidate, revision: number) {
    warn("");
    try {
      const result = await invoke(candidate.projectId, revision, "watch.dismiss", {
        fingerprint: candidate.fingerprint,
      });
      if (!result.ok) warn(message(result.code) ?? result.message);
      await reloadReviews();
    } catch {
      warn(tr("검토 목록을 불러오지 못했어요."));
    }
  }
  const projectGroup = (p: EnvironmentProject) => ({
    key: homeProjectKey(p),
    title: p.isScratch ? (ko ? "프로젝트 없음" : "Without project") : p.title,
  });
  const orbitGroup = (o: Orbit) => {
    const run = o.execution;
    const row = run
      ? entries.find(
          (r) => r.project.id === o.projectId && r.project.environmentId === run.environmentId,
        )
      : undefined;
    if (row) return projectGroup(row.project);
    const review = reviews.find((r) => r.project.id === o.projectId)?.project;
    const linked =
      review?.linkedProjectId &&
      projects.find(
        (p) =>
          p.id === review.linkedProjectId &&
          (!review.linkedEnvironmentId || p.environmentId === review.linkedEnvironmentId),
      );
    if (linked) return projectGroup(linked);
    return o.sample
      ? { key: "sample", title: ko ? "예제" : "Samples" }
      : { key: "reports", title: ko ? "보고서" : "Reports" };
  };
  const groups = new Map<string, Group>();
  const add = (g: { key: string; title: string }, row: Row) => {
    const group = groups.get(g.key) ?? { ...g, rows: [] };
    group.rows.push(row);
    groups.set(g.key, group);
  };
  for (const o of orbits) {
    const companion = o.companion;
    const review = o.execution ? companion : o;
    const project = review && reviews.find((r) => r.project.id === review.projectId)?.project;
    const candidate = project && watches.get(project.id);
    if (
      project?.localWatch &&
      !project.archived &&
      !project.localWatch.paused &&
      candidate?.status === "ready" &&
      candidate.fingerprint !== project.localWatch.dismissedFingerprint
    ) {
      add(orbitGroup(o), {
        key: "watch:" + project.id,
        kind: "watch",
        title:
          tr("감시 폴더 · 새 파일 $1개").replace("$1", String(candidate.files.length)) +
          " · " +
          watchBytes(candidate.totalBytes),
        text: watchTitle(candidate),
        time: candidate.checkedAt,
        todo: true,
        action: {
          label: tr("미리보기"),
          run: () => previewWatch(project.id, candidate.fingerprint),
        },
        secondary: { label: tr("무시"), run: () => void dismiss(candidate, project.revision) },
      });
    }
    add(orbitGroup(o), {
      key: JSON.stringify([o.projectId, o.execution?.environmentId, o.execution?.studyId]),
      kind: "orbit",
      title: o.title,
      text: orbitStatus(o, ko),
      time: o.execution?.checkedAt || Date.parse(o.updatedAt),
      todo: !!o.intervention,
      action: {
        label: o.intervention
          ? tr(o.intervention.ctaLabel)
          : o.execution
            ? tr("실행 보드 열기")
            : tr("이어 보기"),
        run: () => go(o, o.destination),
      },
      secondary: companion
        ? {
            label: companion.execution ? tr("실행 보드 열기") : tr("검토 열기"),
            run: () => go(companion, companion.destination),
          }
        : undefined,
    });
  }
  for (const chat of chats)
    add(projectGroup(chat.project), {
      key: "chat:" + chat.id,
      kind: "chat",
      title: chat.title,
      text: chat.statusLabel,
      time: chat.updatedAt,
      todo: chat.group === "action",
      action: { label: tr("대화 열기"), run: chat.open },
    });
  const latestTime = (g: Group) => Math.max(0, ...g.rows.map((r) => r.time || 0));
  const todos = (g: Group) => g.rows.filter((r) => r.todo).length;
  const ordered = [...groups.values()]
    .map((g) => ({
      ...g,
      rows: [...g.rows].sort(
        (a, b) =>
          Number(b.kind === "watch") - Number(a.kind === "watch") ||
          Number(b.todo) - Number(a.todo) ||
          b.time - a.time,
      ),
    }))
    .sort((a, b) => Number(todos(b) > 0) - Number(todos(a) > 0) || latestTime(b) - latestTime(a));
  const compact = !!resumeReport && (!expanded || !ordered.length);
  const latest = compact
    ? reviews.reduce<(typeof reviews)[number] | undefined>((last, row) => {
        const p = row.project;
        if (p.archived || p.sample) return last;
        return !last || p.updated > last.project.updated ? row : last;
      }, undefined)?.project
    : undefined;
  const itemCount = ordered.reduce((n, group) => n + group.rows.length, 0);
  const move = (from: HTMLElement, step: number) => {
    const root = from.closest("[data-review=project-home]");
    const targets = [...(root?.querySelectorAll<HTMLElement>("[data-home-target]") ?? [])];
    const at = targets.indexOf(from);
    if (at < 0) return;
    targets[Math.min(targets.length - 1, Math.max(0, at + step))]?.focus();
  };
  const keys = {
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      move(event.currentTarget, event.key === "ArrowDown" ? 1 : -1);
    },
  };
  return (
    <section
      data-review="project-home"
      aria-label={tr("연구 현황")}
      className={
        "min-h-0 min-w-0 flex-1 overflow-y-auto scrollbar-gutter-both dark:bg-black/25 " +
        (compact ? "bg-gradient-to-b from-card/40 via-transparent to-transparent" : "")
      }
    >
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-4 py-6 break-keep sm:px-6">
        {compact && (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 py-6 text-center">
            <div className="rounded-2xl border border-border/50 bg-card/60 p-3 shadow-xs">
              <img
                src={ntpoMark}
                draggable={false}
                width={48}
                height={48}
                alt=""
                className="opacity-85 brightness-50 dark:brightness-100"
              />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-page font-medium tracking-tight text-foreground">
                {tr("무엇을 알아볼까요?")}
              </h2>
              <p className="max-w-md text-sm text-muted-foreground">
                {ko
                  ? "가설 설계부터 실험 비교, 시각화 보고서까지 한 곳에서 이어가요."
                  : "Design hypotheses, compare experiments, and share visual reports in one place."}
              </p>
            </div>
          </div>
        )}
        {resumeReport && ordered.length > 0 && (
          <div className="mb-3 flex items-center justify-between gap-1">
            {latest && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      onClick={() => resumeReport(latest.id)}
                      className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    />
                  }
                >
                  <FileTextIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <span className="shrink-0 text-muted-foreground max-sm:sr-only">
                    {tr("이어 보기")}
                  </span>
                  <span className="truncate">{latest.name}</span>
                  <ArrowUpRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                </TooltipTrigger>
                <TooltipPopup>{latest.name}</TooltipPopup>
              </Tooltip>
            )}
            <div className="ml-auto shrink-0">
              <Button
                type="button"
                size="compact"
                variant="ghost-muted"
                aria-expanded={!compact}
                onClick={() => setExpanded(compact)}
              >
                {compact ? tr("작업 목록") : tr("목록 접기")}
                <span className="text-meta tabular-nums">{itemCount}</span>
                <ChevronDownIcon
                  aria-hidden
                  className={`size-4 motion-safe:transition-[rotate] duration-enter ${compact ? "" : "rotate-180"}`}
                />
              </Button>
            </div>
          </div>
        )}
        <div className="@container/start space-y-2">
          {composer}
          {/* Keep the mode switch under the pointer when the research shortcuts appear. */}
          {(compact || shortcuts) && (
            <div
              className={`-mx-2 flex min-h-8 flex-wrap justify-center gap-x-2 gap-y-1 sm:mx-0 ${!ko && compact ? "@max-[22rem]/start:min-h-[4.25rem]" : ""}`}
            >
              {shortcuts}
            </div>
          )}
          {!compact && tools && (
            <div className="flex flex-wrap items-center justify-end gap-1">{tools}</div>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        {compact ? null : !ordered.length ? (
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            {tr("지금 확인할 연구가 없어요.")}
            {emptyAction}
          </div>
        ) : (
          ordered.map((group) => {
            const count = todos(group);
            return (
              <section
                key={group.key}
                aria-label={group.title}
                data-review="project-group"
                className="mt-8 space-y-1"
              >
                <header className="flex min-w-0 items-baseline gap-2 border-b border-border pb-2">
                  <FolderIcon
                    aria-hidden
                    className="size-4 shrink-0 self-center text-muted-foreground"
                  />
                  <h2 className="min-w-0 truncate text-section font-semibold text-foreground">
                    {group.title}
                  </h2>
                  {count > 0 && (
                    <span className="shrink-0 text-meta text-muted-foreground tabular-nums">
                      {ko ? "할 일 " : "To do "}
                      {count}
                    </span>
                  )}
                </header>
                <ul className="divide-y divide-border">
                  {group.rows.map((row) => (
                    <HomeRow key={row.key} row={row} {...keys} />
                  ))}
                </ul>
              </section>
            );
          })
        )}
      </div>
    </section>
  );
}
