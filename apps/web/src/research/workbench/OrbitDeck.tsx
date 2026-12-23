import { SelectionIndicator } from "~/components/ui/SelectionIndicator";
import { useResearchLocale } from "../i18n";
import { formatReportDate } from "../ui";
import { Button } from "~/components/ui/button";
import { tr } from "./translations";
import { useEffect, useId, useState, type ReactNode } from "react";
import {
  recentExecution,
  freshWindowMs,
  rankOrbits,
  type Link,
} from "../../../../../packages/research-workbench-core/src/loop";
import type { UnifiedOrbit as Orbit } from "../home/mergeOrbits";
import { label } from "../loop/ResearchLoopBar";
import { DeckMeta, OrbitPreview, type DeckItem } from "./OrbitPreview";

export function summary(text: string) {
  return text
    .split(" · ")
    .map((value) =>
      tr(value)
        .replace(/^동료 반론 (\d+)건 미해소$/u, tr("동료 반론 $1건 미해소"))
        .replace(/^미검토 주장 (\d+)건$/u, tr("미검토 주장 $1건"))
        .replace(/^주장 (\d+)개$/u, tr("주장 $1개"))
        .replace(/^근거 (\d+)개$/u, tr("근거 $1개"))
        .replace(/^비교 조건 /u, tr("비교 조건") + " ")
        .replace(/^종료 코드 /u, tr("종료 코드") + " "),
    )
    .join(" · ");
}
type Chat = {
  id: string;
  attention: boolean;
  running: boolean;
  title: string;
  status: string;
  open: () => void;
};
const wide = () => window.matchMedia("(min-width: 64rem)").matches;

/**
 * Triage inbox: a dense list on the left and the selected item's full picture on the right.
 * Below 64rem only the list shows and choosing a row opens it.
 */
export function OrbitDeck({
  orbits,
  tools,
  emptyAction,
  extras = [],
  composer,
  framed = true,
  go,
}: {
  orbits: Orbit[];
  tools?: ReactNode;
  emptyAction?: ReactNode;
  extras?: Chat[];
  /** Replaces the preview pane, at every width, while a new study is being written. */
  composer?: ReactNode;
  framed?: boolean;
  go: (o: Orbit, target: Link) => void;
}) {
  const locale = useResearchLocale();
  const base = useId();
  const [filter, select] = useState("all");
  const [picked, pick] = useState<string | null>(null);
  const [now, tick] = useState(Date.now);
  const expiry = orbits.reduce((time, o) => {
    const checked = (o.execution ?? o.companion?.execution)?.checkedAt;
    return (o.orbitState === "running" || o.companion?.orbitState === "running") &&
      checked &&
      recentExecution(checked, now)
      ? Math.min(time, checked + freshWindowMs + 1)
      : time;
  }, Infinity);
  // oxlint-disable-next-line ntpo/react-effect-budget -- Expire only the next snapshot, without polling the server or redrawing idle cards.
  useEffect(() => {
    if (!Number.isFinite(expiry)) return;
    const timer = window.setTimeout(() => tick(Date.now()), Math.max(0, expiry - Date.now()));
    return () => window.clearTimeout(timer);
  }, [expiry]);
  const options = [
    { id: "all", title: tr("전체"), rows: orbits, tasks: extras },
    {
      id: "mine",
      title: tr("개입 필요"),
      rows: orbits.filter((o) => o.intervention && !o.sample),
      tasks: extras.filter((t) => t.attention),
    },
    {
      id: "running",
      title: tr("실행 중"),
      rows: orbits.filter(
        (o) => o.orbitState === "running" || o.companion?.orbitState === "running",
      ),
      tasks: extras.filter((t) => t.running),
    },
    {
      id: "team",
      title: tr("팀원 응답 대기"),
      rows: orbits.filter((o) => o.waitingForTeam && !o.sample),
      tasks: [],
    },
  ];
  const active = options.find((c) => c.id === filter);
  const stamp = (time: number) =>
    Number.isFinite(time) ? formatReportDate(time, locale, true) : null;
  const chatItem = (t: Chat): DeckItem & { stamp: string | null } => ({
    key: "chat:" + t.id,
    kind: "chat",
    title: t.title,
    attention: t.attention,
    error: false,
    meta: (
      <>
        <span className="text-foreground">{tr("대화")}</span> · {t.status}
      </>
    ),
    reason: t.status,
    observations: [],
    links: [],
    action: { label: tr("대화 열기"), run: t.open },
    stamp: null,
  });
  const orbitItem = (o: Orbit): DeckItem & { stamp: string | null } => {
    const companion = o.companion;
    const fresh = o.orbitState === "running" && recentExecution(o.execution?.checkedAt, now);
    const checked = stamp(o.execution?.checkedAt || Date.parse(o.updatedAt));
    const next = o.intervention
      ? tr(o.intervention.ctaLabel)
      : o.execution
        ? tr("실행 보드 열기")
        : o.destination.checkpointId
          ? tr("스냅샷 보기")
          : tr("이어 보기");
    return {
      key: JSON.stringify([o.projectId, o.execution?.environmentId, o.execution?.studyId]),
      kind: "orbit",
      title: o.title,
      attention: !!o.intervention && !o.sample,
      error: o.intervention?.severity === "error",
      orbit: o,
      observation: o.orbitState === "running" ? (fresh ? "recent" : "history") : undefined,
      meta: (
        <>
          {o.sample && <span>{tr("예제")} ·</span>}
          <span className="truncate text-foreground">{label(o)}</span>
          <span className="shrink-0">· {o.roundLabel}</span>
        </>
      ),
      reason: o.intervention
        ? summary(o.intervention.headline)
        : o.lastSummary
          ? summary(o.lastSummary)
          : tr("본문에서 검토할 문장을 선택해 주세요."),
      observations: [o.execution?.observation, companion?.execution?.observation].flatMap((x) =>
        x ? [x] : [],
      ),
      links: [o, ...(companion ? [companion] : [])].flatMap((owner) =>
        owner.other.map((g) => ({
          key: JSON.stringify([owner.projectId, g.kind]),
          title: summary(g.headline),
          open: () => go(owner, g.deepLink),
        })),
      ),
      action: { label: next, run: () => go(o, o.destination) },
      secondary: companion
        ? {
            label: companion.execution ? tr("실행 보드 열기") : tr("검토 열기"),
            run: () => go(companion, companion.destination),
          }
        : undefined,
      stamp: checked && (fresh ? tr("최근 확인") + " " + checked : checked),
    };
  };
  const items = [
    ...(active?.tasks ?? []).map(chatItem),
    ...[...(active?.rows ?? [])].sort(rankOrbits).map(orbitItem),
  ];
  const groups = [
    {
      name: tr("지금 개입 필요"),
      review: "orbit-priority",
      items: items.filter((i) => i.attention),
    },
    {
      name: tr("진행 중 · 대기 · 완료"),
      review: "orbit-compact",
      items: items.filter((i) => !i.attention),
    },
  ].filter((g) => g.items.length);
  const flat = groups.flatMap((g) => g.items);
  const selected = flat.find((i) => i.key === picked) ?? flat[0];
  const optionId = (item: (typeof flat)[number]) => base + "-" + flat.indexOf(item);
  const move = (step: number) => {
    if (!selected) return;
    const next = flat[Math.min(flat.length - 1, Math.max(0, flat.indexOf(selected) + step))];
    if (!next) return;
    pick(next.key);
    document.getElementById(optionId(next))?.focus();
  };
  return (
    <section
      data-review="orbit-deck"
      aria-label={tr("연구 현황")}
      className={
        "flex min-h-0 min-w-0 flex-1 flex-col " +
        (framed ? "overflow-hidden rounded-lg border border-border" : "")
      }
    >
      <div
        data-review="orbit-filters"
        className="selection-track flex h-10 shrink-0 items-center gap-1 overflow-x-auto border-b border-border px-3"
      >
        <SelectionIndicator kind="line" />
        {options.map((c) => (
          <Button
            key={c.id}
            variant={filter === c.id ? "ghost" : "ghost-muted"}
            size="compact"
            aria-pressed={filter === c.id}
            onClick={() => select(c.id)}
          >
            {c.title}
            <span className="text-meta tabular-nums text-muted-foreground">
              {c.rows.length + c.tasks.length}
            </span>
          </Button>
        ))}
        {tools && <div className="ms-auto flex shrink-0 items-center gap-1">{tools}</div>}
      </div>
      <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(21.25rem,42%)_minmax(0,1fr)]">
        <div
          className={
            "min-h-0 min-w-0 overflow-y-auto border-border px-2 py-3 lg:block lg:border-e " +
            (composer ? "hidden" : "")
          }
        >
          {!flat.length ? (
            <div className="flex flex-wrap items-center gap-3 px-2 text-sm text-muted-foreground">
              {tr("지금 확인할 연구가 없어요.")}
              {emptyAction ?? (
                <Button size="sm" variant="outline" onClick={() => select("all")}>
                  {tr("전체")}
                </Button>
              )}
            </div>
          ) : (
            <div
              role="listbox"
              aria-label={tr("연구 현황")}
              aria-activedescendant={selected ? optionId(selected) : undefined}
              className="space-y-4"
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  move(event.key === "ArrowDown" ? 1 : -1);
                } else if (event.key === "Enter" && selected) {
                  event.preventDefault();
                  selected.action.run();
                }
              }}
            >
              {groups.map((group) => (
                <div
                  key={group.review}
                  role="group"
                  aria-label={group.name}
                  data-review={group.review}
                  className="space-y-0.5"
                >
                  <p className="px-3 pb-1 text-reading font-semibold text-muted-foreground">
                    {group.name} <span className="tabular-nums">{group.items.length}</span>
                  </p>
                  {group.items.map((item) => (
                    <div
                      key={item.key}
                      id={optionId(item)}
                      role="option"
                      aria-selected={item === selected}
                      aria-label={item.title}
                      tabIndex={item === selected ? 0 : -1}
                      data-review={item.kind === "chat" ? "chat-card" : "orbit-card"}
                      data-observation={item.observation}
                      onClick={() => {
                        pick(item.key);
                        if (!wide()) item.action.run();
                      }}
                      className="relative flex min-w-0 cursor-pointer flex-col gap-0.5 rounded-lg px-3 py-2 break-keep outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-selected:bg-accent"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <DeckMeta item={item} />
                        </div>
                        {item.stamp && (
                          <span className="shrink-0 text-meta text-muted-foreground tabular-nums">
                            {item.stamp}
                          </span>
                        )}
                      </div>
                      <p className="truncate text-sm font-medium text-foreground">
                        {item.orbit?.primary ? "★ " : ""}
                        {item.title}
                      </p>
                      <div className="flex min-w-0 items-center gap-2">
                        <p className="min-w-0 flex-1 truncate text-meta text-muted-foreground">
                          {item.reason}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
        <div
          className={
            "min-h-0 min-w-0 overflow-y-auto bg-card scrollbar-gutter-both " +
            (composer ? "block" : "hidden lg:block")
          }
        >
          {composer ? (
            <div className="mx-auto w-full max-w-2xl px-6 py-5">{composer}</div>
          ) : selected ? (
            <OrbitPreview item={selected} />
          ) : null}
        </div>
      </div>
    </section>
  );
}
