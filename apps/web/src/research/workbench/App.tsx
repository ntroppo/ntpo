import { useAtomSet } from "@effect/atom-react";
import { archiveTabs } from "../shell/reportTabs";
import { useStableCallback } from "~/hooks/useStableCallback";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { MenuItem, MenuSub, MenuSubPopup, MenuSubTrigger } from "~/components/ui/menu";
import type { RefObject } from "react";
import { publishReviews } from "./directory";
import { statisticsPrefix } from "../../../../../packages/research-workbench-core/src/sampleStudy";
import { takeChatPreview } from "./chatTransfer";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Import, stageWatch, type PendingImport } from "./Import";
import { takeReportSelection, type Picked } from "./openReport";
import { WatchNotice } from "./WatchNotice";
import { useLocalWatch } from "./useLocalWatch";
import { classify, type Folder } from "./archiveLibrary";
import { ReportArchive } from "./ReportArchive";
import { ReportPicker, reportItems } from "./ReportPicker";
import { OpenWorkspaces } from "../shell/OpenWorkspaces";
import { tr } from "./translations";

// @effect-diagnostics cryptoRandomUUID:off - The offline page allocates project IDs before importing files.
import { useImperativeHandle, useState, useEffect, useRef, useEffectEvent } from "react";
import type {
  Home,
  WatchCandidate,
  Preview,
  Workspace,
  Project,
  ReportPreview,
  ReviewAction,
} from "../../../../../packages/research-workbench-core/src/model.ts";
import { invoke, message, type Run, type Input as Payload } from "./client";
import { OrbitDeck, summary } from "./OrbitDeck";
import type {
  Link,
  ResearchLoopOrbit,
} from "../../../../../packages/research-workbench-core/src/loop.ts";
import { forgetDrafts } from "./drafts";
import { Reader } from "./Reader";
import { ReviewMenu } from "./ReviewMenu";
function phases() {
  return {
    explore: tr("탐색"),
    experiment: tr("실험"),
    submit: tr("제출"),
    review: tr("리뷰"),
    closed: tr("종료"),
  };
}
import { ReviewDialog } from "./ReviewDialog";
import { getResearchLocale, useResearchLocale } from "../i18n";
import { formatReportDate } from "../ui";
import { ArrowLeftIcon, FileTextIcon, PlusIcon } from "~/components/solar";
// The review projection falls back to a project goal or a writing prompt before
// the first claim. Keep those source strings out of the list's status column.
function reportStatus(orbit: ResearchLoopOrbit) {
  if (orbit.intervention) return summary(orbit.intervention.headline);
  if (orbit.waitingForTeam) return tr("팀원 응답 대기");
  if (orbit.destination.checkpointId) return tr("스냅샷 저장됨");
  if (orbit.activeNodeId === "collect") return tr("검토 전");
  return orbit.lastSummary ? summary(orbit.lastSummary) : null;
}
let remembered = "";
function rememberProject(id: string) {
  remembered = id;
}

async function previewReport(projectId: string) {
  const result = await invoke<ReportPreview>(projectId, 0, "reports.preview");
  if (!result.ok) throw Error(result.code);
  return result.data;
}
export function ReviewWorkbench({
  tabs,
  registerFlush,
  chooseProject,
  entry,
}: {
  tabs?: boolean;
  chooseProject?: (id: string, link?: Link) => void;
  entry?: { projectId: string | undefined; intent: string | undefined; target: string | undefined };
  registerFlush?: RefObject<(() => Promise<boolean>) | null>;
} = {}) {
  useResearchLocale();
  const embedded = !window.reviewBridge.offline;
  const setReports = useAtomSet(archiveTabs);
  const [checked, cache] = useState<ResearchLoopOrbit[]>([]);
  const [destination, jump] = useState<Link | null>(null);
  const [home, setHome] = useState<Home[]>([]),
    [current, set] = useState<Workspace | null>(null),
    [error, warn] = useState(""),
    [busy, lock] = useState(false);
  const watches = useLocalWatch();
  const [staged, stage] = useState<(PendingImport & { folder?: Folder }) | null>(null);
  const [modal, show] = useState<"new" | "edit" | null>(null);
  const active = useRef({ id: "home", revision: 0 });
  const flush = useRef<null | (() => Promise<boolean>)>(null);
  const [readerTools, setReaderTools] = useState<HTMLDivElement | null>(null);
  const [conflict, other] = useState<Workspace | null>(null);
  const [notice, setNotice] = useState("");
  const noticeTimer = useRef<number | undefined>(undefined);
  const announce = useStableCallback((message: string, durationMs?: number) => {
    window.clearTimeout(noticeTimer.current);
    setNotice(message);
    if (durationMs) {
      noticeTimer.current = window.setTimeout(() => setNotice(""), durationMs);
    }
  });
  const inFlight = useRef<Promise<boolean> | null>(null);
  const visibleProject = useRef("home");
  async function call<T>(method: string, input: Payload = {}) {
    const scope = active.current;
    const result = await invoke<T>(scope.id, scope.revision, method, input);
    if (!result.ok) {
      if (result.code === "REVISION_CONFLICT") {
        const fresh = await invoke<Workspace>(scope.id, 0, "projects.resume");
        if (fresh.ok) other(fresh.data);
      }
      if (result.code !== "CANCELLED")
        warn(message(result.code) ?? tr("작업을 마치지 못했어요 ·") + " " + result.code);
      throw Error(result.code);
    }
    if (scope === active.current) scope.revision = Math.max(scope.revision, result.revision);
    return result.data;
  }
  const run: Run = call;
  async function refresh() {
    const rows = await call<Home[]>("projects.home");
    if (tabs) {
      const available = reportItems(rows);
      setReports((previous) =>
        previous.flatMap((tab) => {
          const match = available.find((r) => r.project.id === tab.id);
          return match ? [{ id: tab.id, title: match.title }] : [];
        }),
      );
    }
    publishReviews(rows);
    setHome(rows);
    cache(await call<ResearchLoopOrbit[]>("loops.snapshot"));
    return rows;
  }
  async function open(id: string, target?: Link, demo = false) {
    const result = await invoke<Workspace>(id, 0, "projects.resume");
    if (result.ok) {
      active.current = { id, revision: result.data.project.revision };
      visibleProject.current = id;
      if (embedded) rememberProject(id);
      set(result.data);
      const pair = demo ? result.data.comparisons.at(-1) : undefined;
      jump(
        pair
          ? {
              panel: "compare",
              versionId: pair.version,
              claimId: pair.claim,
              comparisonId: pair.id,
            }
          : (target ?? null),
      );
      show(null);
      other(null);
    } else warn(result.message);
  }
  async function task(fn: () => Promise<unknown>) {
    if (inFlight.current) return;
    const finished = Promise.withResolvers<boolean>();
    inFlight.current = finished.promise;
    let saved = true;
    lock(true);
    warn("");
    announce("");
    try {
      await fn();
    } catch (e) {
      if (!(e instanceof Error && e.message === "CANCELLED")) {
        saved = false;
        warn((prev) => prev || tr("저장하지 못했어요. 입력한 내용을 확인해 주세요."));
      }
    } finally {
      lock(false);
      inFlight.current = null;
      finished.resolve(saved);
    }
  }
  const save = async () => !flush.current || (await flush.current());
  async function leave() {
    if (!(await save())) return;
    await refresh();
    active.current = { id: "home", revision: 0 };
    visibleProject.current = "home";
    rememberProject("");
    set(null);
    show(null);
  }
  async function example(rows: Home[], stats: boolean) {
    const item = rows.find(
      ({ project: p }) => p.sample && !p.archived && p.id.startsWith(statisticsPrefix) === stats,
    );
    if (item) await open(item.project.id, undefined, stats);
    else await start(true, false, stats);
  }
  async function chooseFiles(target?: string, folder?: Folder) {
    const transfer = target ? takeReportSelection(target) : undefined;
    if (target && !transfer) return;
    if (!(await save())) return;
    const previous = active.current;
    active.current = { id: transfer?.id ?? "prj-" + crypto.randomUUID(), revision: 0 };
    let picked: Picked;
    try {
      picked = transfer?.picked ?? (await call<Picked>("imports.choose"));
    } catch (error) {
      active.current = previous;
      throw error;
    }
    if (current) {
      visibleProject.current = "home";
      set(null);
    }
    let preview: Preview | null = null;
    try {
      preview = await call<Preview>("imports.preview", {
        handle: picked.handle,
        encoding: "utf-8",
      });
    } finally {
      // A failed preview still allows the user to choose another file.
      stage({ direct: true, picked, preview, ...(folder ? { folder } : {}) });
      show("new");
    }
  }
  async function start(sample = false, existing = false, stats = false) {
    if (!(await save())) return;
    if (!existing)
      active.current = {
        id: (stats ? statisticsPrefix : sample ? "sample-" : "prj-") + crypto.randomUUID(),
        revision: 0,
      };
    if (!sample) {
      stage(null);
      show("new");
      return;
    }
    const preview = await call<Preview>("imports.preview", { sample: true, v2: existing });
    await commit(preview, preview.title);
  }
  async function commit(preview: Preview, name: string) {
    const id = active.current.id;
    const version = await call<string>("imports.commit", {
      handle: preview.id,
      name,
      ...(staged?.preview?.id === preview.id ? staged.link : undefined),
    });
    if (staged && "direct" in staged && staged.folder) classify([id], staged.folder);
    await call("projects.saveResume", {
      version,
      file: preview.files.find((f) => f.kind === "markdown")?.name ?? preview.files[0]?.name,
    });
    await open(id, undefined, preview.sample && id.startsWith(statisticsPrefix));
    await refresh();
  }
  async function previewWatch(id: string, fingerprint: string) {
    if (!(await save())) return;
    if (active.current.id !== id) await open(id);
    if (active.current.id !== id) return;
    stage(await stageWatch(run, { fingerprint }));
    show("new");
  }
  async function watchChanged() {
    const rows = await refresh();
    const project = rows.find((r) => r.project.id === active.current.id)?.project;
    if (project)
      set((previous) =>
        previous?.project.id === project.id ? { ...previous, project } : previous,
      );
  }
  async function dismissWatch(project: Project, fingerprint: string) {
    if (current) {
      if (!(await save())) return;
      await run("watch.dismiss", { fingerprint });
      await watchChanged();
    } else {
      const result = await invoke(project.id, project.revision, "watch.dismiss", { fingerprint });
      await refresh();
      if (!result.ok) warn(message(result.code) ?? result.message);
    }
  }
  const initialized = useRef(false);
  const initial = useEffectEvent(async () => {
    if (initialized.current) return;
    initialized.current = true;
    try {
      const rows = await refresh();
      if (embedded && entry?.intent === "chat" && entry.target) {
        const transfer = takeChatPreview(entry.target);
        if (!transfer) {
          warn(tr("미리보기가 만료됐어요. 대화에서 다시 열어 주세요."));
          return;
        }
        const { id, revision, staged } = transfer;
        if (revision) {
          await open(id);
          if (active.current.id !== id || active.current.revision !== revision) {
            warn(tr("미리보기가 만료됐어요. 대화에서 다시 열어 주세요."));
            return;
          }
          if (staged.preview.duplicate) {
            await call("imports.cancel");
            await open(id, { panel: "read", versionId: staged.preview.duplicate });
            return;
          }
        } else active.current = { id, revision };
        stage(staged);
        show("new");
      } else if (entry?.projectId) {
        const item = rows.find((r) => r.project.id === entry.projectId);
        if (item) {
          const o = item.orbit;
          const link = [o.destination, ...o.other.map((g) => g.deepLink)].find(
            (l) => JSON.stringify(l) === entry.target,
          );
          await open(
            entry.projectId,
            entry.intent === "handoff" && entry.target
              ? { panel: "read", versionId: entry.target }
              : link,
          );
          if (entry.intent === "watch" && entry.target && active.current.id === entry.projectId) {
            await task(() => previewWatch(item.project.id, entry.target ?? ""));
          }
          if (entry.intent === "archive" && active.current.id === entry.projectId) show("edit");
        } else warn(tr("자료가 없어요."));
      } else if (entry?.intent === "import") await task(() => chooseFiles(entry.target));
      else if (entry?.intent === "sample" || entry?.intent === "statistics") {
        await example(rows, entry.intent === "statistics");
      } else if (
        !tabs &&
        embedded &&
        !entry?.intent &&
        rows.some((r) => r.project.id === remembered)
      )
        await open(remembered);
      else if (!embedded && rows.length) {
        const id = await call<string | null>("projects.lastOpen");
        if (
          id &&
          active.current.id === "home" &&
          rows.some(({ project }) => project.id === id && !project.archived)
        )
          await open(id);
      }
    } catch {
      warn(tr("검토 목록을 불러오지 못했어요."));
    }
  });
  const onFocus = useEffectEvent(() => {
    void call<ResearchLoopOrbit[]>("loops.snapshot")
      .then(cache)
      .catch(() => warn(tr("실행 상태를 불러오지 못했어요.")));
  });
  const beforeLeave = useStableCallback(async () => {
    if (inFlight.current && !(await inFlight.current)) return false;
    return save();
  });
  const onClose = useStableCallback(async () => {
    if (!(await beforeLeave())) return false;
    if (embedded) return true;
    const result = await invoke(visibleProject.current, 0, "projects.remember");
    if (!result.ok) warn(message(result.code) ?? tr("검토 저장소를 열 수 없어요."));
    return result.ok;
  });
  useImperativeHandle(registerFlush, () => beforeLeave, [beforeLeave]);
  // oxlint-disable-next-line ntpo/react-effect-budget -- Load only the isolated desktop index and register window-level open navigation.
  useEffect(() => {
    queueMicrotask(initial);
    const update = () => onFocus();
    window.addEventListener("focus", update);
    const off = window.reviewBridge.onClose(onClose);
    return () => {
      window.clearTimeout(noticeTimer.current);
      window.removeEventListener("focus", update);
      off();
    };
  }, [onClose]);
  function openTool(name: "edit") {
    void task(async () => {
      if (await save()) show(name);
    });
  }
  // oxlint-disable-next-line ntpo/react-effect-budget -- Bind the desktop shortcuts to the current project and modal state.
  useEffect(() => {
    const menu = (action: ReviewAction) => {
      if (busy || modal || inFlight.current) return;
      if (action === "open") void task(() => chooseFiles());
      if (action === "settings" && current) openTool("edit");
    };
    const off = window.reviewBridge.onMenu?.(menu);
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || busy || e.repeat) return;
      if (e.key === "Escape" && modal) {
        show(null);
        void call("imports.cancel");
        return;
      }
      if (modal || document.querySelector('[role="dialog"][data-open]')) return;
      if (!current && (e.ctrlKey || e.metaKey) && e.key === "f") {
        const search = document.querySelector<HTMLInputElement>(
          '[data-review="archive"] input[type="search"]',
        );
        if (search) {
          e.preventDefault();
          search.focus();
          search.select();
        }
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        if (embedded && current) void task(() => start(current.project.sample, true));
        else menu("open");
      }
      if (!embedded && current && e.metaKey && !e.altKey && !e.shiftKey && e.key === ",") {
        e.preventDefault();
        menu("settings");
      }
      if (e.altKey && e.key === "ArrowLeft" && !e.defaultPrevented) {
        e.preventDefault();
        if (chooseProject) chooseProject("");
        else void task(leave);
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      off?.();
      window.removeEventListener("keydown", key);
    };
  });
  const reports = reportItems(home);
  const orbits = home.map((r) => r.orbit).concat(embedded ? [] : checked);
  function go(o: ResearchLoopOrbit, target: Link) {
    if (o.execution) {
      if (!embedded) {
        warn(tr("실행 화면은 일반 모드에서 열 수 있어요."));
        return;
      }
      void task(() => run("mode.chat", { token: o.token, panel: target.panel }));
      return;
    }
    if (chooseProject) chooseProject(o.projectId, target);
    else void task(() => open(o.projectId, target));
  }
  const last = home
    .filter((r) => !r.project.archived)
    .sort((a, b) => b.project.updated.localeCompare(a.project.updated))[0];

  const tabbed = !!tabs;
  const closeReport = () => {
    if (!chooseProject) return void task(leave);
    void beforeLeave().then((ok) => {
      if (!ok || !current) return;
      setReports((previous) => previous.filter((tab) => tab.id !== current.project.id));
      chooseProject("");
    });
  };
  const selectReport = (id: string) => {
    if (chooseProject) {
      chooseProject(id);
      return;
    }
    void task(async () => {
      if (!id) await leave();
      else if (await save()) await open(id);
    });
  };
  const currentTitle =
    reports.find(({ project }) => project.id === current?.project.id)?.title ??
    current?.project.name ??
    "";
  const otherReports = reports.filter(({ project }) => project.id !== current?.project.id);
  return (
    <div
      data-review="workbench"
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-background break-keep text-sm leading-relaxed tabular-nums text-foreground"
      aria-busy={busy}
    >
      <WorkspacePageHeader
        electron={embedded}
        className="@container/reports min-w-0 border-b border-border max-sm:gap-0.5"
      >
        {tabs && (
          <OpenWorkspaces
            review
            report={
              current ? { id: current.project.id, title: currentTitle, close: closeReport } : null
            }
          />
        )}
        <div
          className="flex min-w-0 items-center gap-0.5 @lg/reports:gap-1.5"
          style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
        >
          {current && !tabbed && (
            <Button
              variant="ghost"
              size="icon-sm"
              title={tr("검토 홈")}
              aria-label={tr("검토 홈")}
              onClick={closeReport}
            >
              <ArrowLeftIcon />
            </Button>
          )}
          {(current ? !tabbed : !embedded) && (
            <ReportPicker current={current?.project} reports={reports} onSelect={selectReport} />
          )}
          {current ? (
            <div ref={setReaderTools} className="shrink-0" />
          ) : (
            <ReviewMenu>
              <MenuItem onClick={() => void task(() => start())}>
                {tr("본문 붙여넣어 열기")}
              </MenuItem>
            </ReviewMenu>
          )}
        </div>
      </WorkspacePageHeader>
      <main className="scrollbar-gutter-both relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
        {error && !modal && (
          <div
            role="alert"
            data-review="alert"
            className="absolute inset-x-3 top-12 z-20 flex items-center justify-between gap-2 rounded-lg border border-border border-l-2 border-l-destructive bg-popover px-4 py-2 text-foreground shadow-sm"
          >
            {error}
            <Button variant="ghost" size="sm" onClick={() => warn("")}>
              {tr("닫기")}
            </Button>
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="pointer-events-none absolute bottom-4 left-4 z-10 rounded-md border border-border bg-popover px-3 py-2 shadow-sm"
          >
            {notice}
          </div>
        )}
        {current ? (
          <Reader
            key={current.project.id + ":" + current.versions.length}
            watchNotice={
              <WatchNotice
                candidate={watches.get(current.project.id)}
                preview={(fingerprint) =>
                  void task(() => previewWatch(current.project.id, fingerprint))
                }
                dismiss={(fingerprint) =>
                  void task(() => dismissWatch(current.project, fingerprint))
                }
              />
            }
            state={current}
            run={run}
            flush={flush}
            toolbarHost={readerTools}
            reportMenu={
              tabbed &&
              otherReports.length > 0 && (
                <MenuSub>
                  <MenuSubTrigger>{tr("다른 보고서 열기")}</MenuSubTrigger>
                  <MenuSubPopup className="max-w-[min(24rem,var(--available-width))]">
                    {otherReports.map(({ project, title, date }) => (
                      <MenuItem key={project.id} onClick={() => selectReport(project.id)}>
                        <span className="min-w-0 flex-1 wrap-anywhere break-keep">
                          {project.sample && tr("[예제]") + " "}
                          {title}
                          <span className="block text-detail text-muted-foreground">{date}</span>
                        </span>
                      </MenuItem>
                    ))}
                  </MenuSubPopup>
                </MenuSub>
              )
            }
            projectActions={
              <>
                <MenuItem onClick={() => openTool("edit")}>{tr("프로젝트 설정")}</MenuItem>
                {current.project.localWatch && (
                  <>
                    <MenuItem
                      onClick={() =>
                        void task(async () => {
                          const [candidate] = await run<WatchCandidate[]>("watch.scan");
                          if (candidate?.errorCode)
                            warn(message(candidate.errorCode) ?? candidate.errorCode);
                          else
                            announce(
                              current.project.localWatch?.paused
                                ? tr("일시중지됨")
                                : candidate?.status === "writing"
                                  ? tr("파일 완료 대기 중")
                                  : tr("감시 폴더를 확인했어요."),
                            );
                        })
                      }
                    >
                      {tr("감시 폴더 지금 확인")}
                    </MenuItem>
                    <MenuItem
                      onClick={() =>
                        void task(async () => {
                          if (await save()) {
                            await run("watch.unbind");
                            await watchChanged();
                          }
                        })
                      }
                    >
                      {tr("감시 폴더 연결 해제")}
                    </MenuItem>
                  </>
                )}
              </>
            }
            refresh={async () => {
              await open(current.project.id);
              await refresh();
            }}
            orbit={home.find((h) => h.project.id === current.project.id)?.orbit}
            destination={destination}
            task={task}
            warn={warn}
            notify={announce}
            onNew={() => void task(() => start(current.project.sample, true))}
          />
        ) : (
          <section
            data-review="landing"
            className="mx-auto w-full max-w-6xl space-y-6 px-6 py-8 reader:px-10"
          >
            {!reports.length && (
              <div
                data-review="loop-heading"
                className="flex flex-wrap items-center justify-between gap-4"
              >
                <h1 className="text-page font-semibold tracking-tight">{tr("보고서")}</h1>
                <Button
                  type="button"
                  variant="default"
                  size={embedded ? "sm" : "lg"}
                  disabled={busy}
                  onClick={() => void task(chooseFiles)}
                >
                  {embedded ? <PlusIcon aria-hidden /> : <FileTextIcon aria-hidden />}
                  {embedded ? tr("보고서 추가") : tr("보고서 열기")}
                </Button>
              </div>
            )}
            {home.map(({ project }) => (
              <WatchNotice
                key={project.id}
                title={project.name}
                candidate={watches.get(project.id)}
                preview={(fingerprint) => void task(() => previewWatch(project.id, fingerprint))}
                dismiss={(fingerprint) => void task(() => dismissWatch(project, fingerprint))}
              />
            ))}
            {reports.length ? (
              <>
                <ReportArchive
                  reports={reports}
                  add={(folder) => void task(() => chooseFiles(undefined, folder))}
                  busy={busy}
                  open={(o) => go(o, o.destination)}
                  search={(query) =>
                    call<{ projectId: string; snippet: string }[]>("reports.search", { query })
                  }
                  preview={previewReport}
                />
                {!embedded &&
                  (() => {
                    const deckOrbits =
                      checked.length > 0 ? checked : orbits.filter((o) => o.intervention);
                    return deckOrbits.length > 0 ? <OrbitDeck orbits={deckOrbits} go={go} /> : null;
                  })()}
              </>
            ) : orbits.length ? (
              <OrbitDeck
                orbits={orbits.map((orbit) =>
                  orbit.execution ? orbit : { ...orbit, lastSummary: reportStatus(orbit) },
                )}
                go={go}
              />
            ) : (
              <p className="text-sm leading-relaxed text-muted-foreground">
                {tr("아직 보고서가 없어요.")}
              </p>
            )}
            {last && !(embedded && orbits.some((o) => o.projectId === last.project.id)) && (
              <div data-review="last-open" className="space-y-2 border-t border-border pt-5">
                <h2 className="text-section font-semibold text-foreground">
                  {tr("최근 프로젝트")}
                </h2>
                <Button
                  variant="ghost"
                  size="sm-multiline"
                  data-review="project"
                  className="max-w-full flex-wrap justify-start"
                  onClick={() =>
                    chooseProject
                      ? chooseProject(last.project.id)
                      : void task(() => open(last.project.id))
                  }
                >
                  {last.project.sample ? tr("예제 · ") : ""}
                  {last.project.name}
                  <small className="text-sm text-muted-foreground">
                    {phases()[last.project.phase]} ·{" "}
                    {last.project.goal ||
                      formatReportDate(last.project.updated, getResearchLocale()) ||
                      last.project.updated.slice(0, 10)}
                  </small>
                </Button>
              </div>
            )}
          </section>
        )}
      </main>
      {modal && (
        <ReviewDialog
          dismiss={() => {
            show(null);
            void task(() => call("imports.cancel"));
          }}
          title={modal === "new" ? tr("가져오기") : tr("프로젝트 설정")}
        >
          {modal === "new" ? (
            <Import initial={staged} run={run} task={task} commit={commit} existing={!!current} />
          ) : modal === "edit" && current ? (
            <Settings
              project={current.project}
              apply={(props, remove) =>
                void task(async () => {
                  await run(remove ? "projects.delete" : "projects.update", props);
                  if (remove) forgetDrafts(current.project.id);
                  if (remove || props.archived) {
                    flush.current = null;
                    await leave();
                  } else {
                    await open(current.project.id);
                    await refresh();
                  }
                })
              }
            />
          ) : null}
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
        </ReviewDialog>
      )}
      {conflict && (
        <ReviewDialog title={tr("새로 저장된 판단이 있어요")} dismiss={() => other(null)}>
          <h2 className="text-section font-semibold text-foreground">
            {tr("새로 저장된 판단이 있어요")}
          </h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {tr("이 창 ·")}
            {current?.decisions.at(-1)?.reason}
          </p>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {tr("다른 창 ·")}
            {conflict.decisions.at(-1)?.reason}
          </p>
          <Button variant="outline" size="sm" onClick={() => other(null)}>
            {tr("초안으로 돌아가기")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => location.reload()}>
            {tr("저장된 버전 열기")}
          </Button>
        </ReviewDialog>
      )}
    </div>
  );
}
function Settings({
  project,
  apply,
}: {
  project: Project;
  apply: (data: Payload, remove?: boolean) => void;
}) {
  const [deleting, showDelete] = useState(false);
  const [p, set] = useState(project),
    [name, check] = useState("");
  return (
    <>
      <h2 className="text-section font-semibold text-foreground">{tr("프로젝트 설정")}</h2>
      <label className="grid min-w-0 gap-1 text-sm">
        {tr("프로젝트 이름")}
        <Input
          nativeInput
          value={p.name}
          maxLength={80}
          onChange={(e) => set({ ...p, name: e.target.value })}
        />
      </label>
      <label className="grid min-w-0 gap-1 text-sm">
        {tr("목표")}
        <Input nativeInput value={p.goal} onChange={(e) => set({ ...p, goal: e.target.value })} />
      </label>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => apply({ ...p })}>
          {tr("저장")}
        </Button>
        <Button variant="outline" size="sm" onClick={() => apply({ ...p, archived: !p.archived })}>
          {p.archived ? tr("보관 해제") : tr("보관")}
        </Button>
      </div>
      <section className="min-w-0 space-y-2 border-t border-border py-2">
        <Button
          variant="ghost-muted"
          size="sm"
          aria-expanded={deleting}
          onClick={() => {
            check("");
            showDelete(!deleting);
          }}
        >
          {tr("프로젝트 영구 삭제")}
        </Button>
        {deleting && (
          <>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {tr("앱에 저장한 자료를 지워요. 원본 파일과 외부 백업은 남아요.")}
            </p>
            <Input
              nativeInput
              size="sm"
              placeholder={tr("확인하려면 프로젝트 이름 입력")}
              value={name}
              onChange={(e) => check(e.target.value)}
            />
            <Button
              variant="destructive-outline"
              size="sm"
              disabled={name !== project.name}
              onClick={() => apply({ name }, true)}
            >
              {tr("영구 삭제")}
            </Button>
          </>
        )}
      </section>
    </>
  );
}
