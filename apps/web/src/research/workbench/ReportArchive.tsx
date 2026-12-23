import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import { useEffect, useEffectEvent, useState } from "react";
import { useAtom } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { useProjects } from "~/state/entities";
import {
  ChevronRightIcon,
  FolderIcon,
  PlusIcon,
  ListIcon,
  ListChecksIcon,
  SearchIcon,
  CheckIcon,
} from "~/components/solar";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { ArchiveCard } from "./ArchiveCard";
import { classify, libraryFolders, useLibrary, type Folder } from "./archiveLibrary";
import { ReviewDialog } from "./ReviewDialog";
import type { ResearchLoopOrbit } from "../../../../../packages/research-workbench-core/src/loop.ts";
import type { ReportPreview } from "../../../../../packages/research-workbench-core/src/model.ts";

import type { reportItems } from "./ReportPicker";
import { tr } from "./translations";

type Report = ReturnType<typeof reportItems>[number];
type Hit = { projectId: string; snippet: string };
type Loaded = ReportPreview | "error";

const meta = ({ date, files }: Report) =>
  date + (files ? " · " + tr("파일 {n}개").replace("{n}", String(files)) : "");

function Preview({
  report,
  loaded,
  related,
  openRelated,
  open,
}: {
  report: Report;
  loaded: Loaded | undefined;
  related: readonly Report[];
  openRelated: (orbit: ResearchLoopOrbit) => void;
  open: () => void;
}) {
  const data = loaded === "error" ? undefined : loaded;
  return (
    <article
      data-review="archive-preview"
      aria-label={report.title}
      className="min-w-0 space-y-5 wrap-anywhere"
    >
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <h2 className="text-section font-semibold">{report.title}</h2>
          <p className="text-meta text-muted-foreground">
            <time dateTime={report.project.updated}>{meta(report)}</time>
          </p>
        </div>
        <Button type="button" size="sm" className="shrink-0" onClick={open}>
          {tr("열기")}
        </Button>
      </header>
      {loaded === "error" ? (
        <p className="text-reading text-muted-foreground">{tr("미리보기를 불러오지 못했어요.")}</p>
      ) : data?.summary ? (
        <p className="max-w-prose text-reading">{data.summary}</p>
      ) : data ? (
        <p className="text-reading text-muted-foreground">{tr("본문 미리보기가 없어요.")}</p>
      ) : null}
      {!!data?.headings.length && (
        <section aria-label={tr("목차")} className="space-y-2">
          <h3 className="text-meta font-medium text-muted-foreground">{tr("목차")}</h3>
          <ol className="space-y-1 text-reading">
            {data.headings.map((heading, index) => (
              // oxlint-disable-next-line react/no-array-index-key -- headings can repeat; order is their identity
              <li key={index}>{heading}</li>
            ))}
          </ol>
        </section>
      )}
      {related.length > 0 && (
        <section aria-label={tr("이 결정이 쓰인 다른 연구")} className="space-y-2">
          <h3 className="text-meta font-medium text-muted-foreground">
            {tr("이 결정이 쓰인 다른 연구")}
          </h3>
          <ul className="space-y-1">
            {related.map((item) => (
              <li key={item.project.id}>
                <button
                  type="button"
                  className="cursor-pointer text-left text-reading underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  onClick={() => openRelated(item.orbit)}
                >
                  {item.title}{" "}
                  <span className="text-meta text-muted-foreground">· {item.date}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!!data?.files.length && (
        <section aria-label={tr("파일")} className="space-y-2">
          <h3 className="text-meta font-medium text-muted-foreground">{tr("파일")}</h3>
          <p className="text-detail text-muted-foreground">{data.files.join(" · ")}</p>
        </section>
      )}
    </article>
  );
}

// Return to the same selection when moving between the report and list tabs.
const archiveQuery = Atom.family((_bridge: Window["reviewBridge"]) =>
  Atom.make("").pipe(Atom.keepAlive, Atom.withLabel("research:archive-query")),
);
const archiveFilter = Atom.family((_bridge: Window["reviewBridge"]) =>
  Atom.make("all").pipe(Atom.keepAlive, Atom.withLabel("research:archive-filter")),
);
const archiveSort = Atom.family((_bridge: Window["reviewBridge"]) =>
  Atom.make("newest").pipe(Atom.keepAlive, Atom.withLabel("research:archive-sort")),
);
export function ReportArchive({
  reports,
  open,
  search,
  preview,
  add,
  busy,
}: {
  add: (folder?: Folder) => void;
  busy: boolean;
  reports: readonly Report[];
  open: (orbit: ResearchLoopOrbit) => void;
  search: (query: string) => Promise<Hit[]>;
  preview: (projectId: string) => Promise<ReportPreview>;
}) {
  const projects = useProjects();
  const [prefs, change] = useLibrary();
  const { byId, options } = libraryFolders(reports, projects, prefs);
  const [filter, filterBy] = useAtom(archiveFilter(window.reviewBridge));
  const [sort, sortBy] = useAtom(archiveSort(window.reviewBridge));
  const [picked, pick] = useState<string[] | null>(null);
  const [moving, move] = useState<string[] | null>(null);
  const [info, inspect] = useState<{ report: Report; loaded: Loaded | undefined } | null>(null);
  const [target, select] = useState("");
  const [custom, setCustom] = useState("");
  const [query, setQuery] = useAtom(archiveQuery(window.reviewBridge));
  const [hits, setHits] = useState<{ query: string; snippets: Map<string, string> } | null>(null);
  const q = query.trim();
  const lookup = useEffectEvent(search);
  // oxlint-disable-next-line ntpo/react-effect-budget -- Debounce searches and invalidate responses when switching report tabs.
  useEffect(() => {
    if (!q) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void lookup(q)
        .then((found) => {
          if (!active) return;
          const snippets = new Map<string, string>();
          for (const hit of found)
            if (!snippets.get(hit.projectId)) snippets.set(hit.projectId, hit.snippet);
          setHits({ query: q, snippets });
        })
        .catch(() => {});
    }, 200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [q]);
  const body = hits?.query === q ? hits.snippets : null;
  const recent = new Map(prefs.recent.map((id, i) => [id, i]));
  const stars = new Set(prefs.stars);
  const count = reports.filter((r) => byId.get(r.project.id)?.key === "unfiled").length;
  const shown = reports
    .filter(({ project, title }) => {
      const folder = byId.get(project.id);
      if (filter === "recent" && !recent.has(project.id)) return false;
      if (filter === "stars" && !stars.has(project.id)) return false;
      if (filter === "unfiled" && folder?.key !== "unfiled") return false;
      return (
        !q ||
        [folder?.title, title].some((s) => s?.toLowerCase().includes(q.toLowerCase())) ||
        body?.has(project.id)
      );
    })
    .sort((a, b) => {
      if (sort === "title") return a.title.localeCompare(b.title);
      if (filter === "recent" && sort === "newest")
        return (recent.get(a.project.id) ?? 0) - (recent.get(b.project.id) ?? 0);
      return (sort === "oldest" ? 1 : -1) * a.project.updated.localeCompare(b.project.updated);
    });
  const groups = new Map<string, { folder: Folder; items: Report[] }>();
  for (const report of shown) {
    const folder = byId.get(report.project.id);
    if (!folder) continue;
    const group = groups.get(folder.key) ?? { folder, items: [] };
    group.items.push(report);
    groups.set(folder.key, group);
  }
  const launch = (orbit: ResearchLoopOrbit) => {
    change((p) => ({
      ...p,
      recent: [orbit.projectId, ...p.recent.filter((id) => id !== orbit.projectId)].slice(0, 50),
    }));
    inspect(null);
    open(orbit);
  };
  const organize = (ids: string[]) => {
    inspect(null);
    setCustom("");
    select(ids.length === 1 ? (byId.get(ids[0] ?? "")?.key ?? "") : "");
    move(ids);
  };
  const filters = [
    ["all", tr("전체")],
    ["recent", tr("최근 열람")],
    ["stars", tr("즐겨찾기")],
    ["unfiled", tr("미분류") + " " + count],
  ] as const;
  const chosen =
    target === "custom" && custom.trim()
      ? { key: "custom:" + custom.trim(), title: custom.trim() }
      : options.find((o) => o.key === target);
  return (
    <div data-review="archive" className="@container/archive space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-page font-semibold tracking-tight">{tr("보고서")}</h1>
        <div className="relative w-3/5 max-w-72">
          <InputGroup>
            <InputGroupAddon>
              <SearchIcon aria-hidden />
            </InputGroupAddon>
            <InputGroupInput
              nativeInput
              type="search"
              aria-label={tr("보고서 검색")}
              placeholder={tr("제목·본문 검색")}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                pick(null);
              }}
            />
          </InputGroup>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {filters.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              className="cursor-pointer border-b-2 border-transparent py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground aria-pressed:border-foreground aria-pressed:font-medium aria-pressed:text-foreground"
              onClick={() => {
                filterBy(key);
                pick(null);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="ms-auto flex w-full flex-wrap items-center justify-between gap-1 @md/archive:gap-2 @3xl/archive:w-auto">
          {picked ? (
            <div className="flex flex-wrap items-center gap-2">
              <span aria-live="polite">
                {tr("{n}개 선택").replace("{n}", String(picked.length))}
              </span>
              <Button size="sm" variant="ghost-muted" onClick={() => pick(null)}>
                {tr("취소")}
              </Button>
              <Button size="sm" disabled={!picked.length} onClick={() => organize(picked)}>
                {tr("분류 변경")}
              </Button>
            </div>
          ) : (
            <Button
              variant="ghost-muted"
              size="sm"
              aria-label={tr("여러 개 선택")}
              disabled={!shown.some((r) => !r.project.sample)}
              onClick={() => pick([])}
            >
              <ListChecksIcon aria-hidden />
              <span className="hidden @md/archive:inline">{tr("여러 개 선택")}</span>
            </Button>
          )}

          <ChoiceSelect
            inline
            aria-label={tr("정렬")}
            value={sort}
            onValueChange={(value) => sortBy(value)}
            options={[
              { value: "newest", label: filter === "recent" ? tr("최근 열람순") : tr("최신순") },
              { value: "title", label: tr("이름순") },
              { value: "oldest", label: tr("오래된순") },
            ]}
          />
          <div className="flex rounded-lg bg-muted p-0.5">
            {[false, true].map((list) => (
              <Button
                key={String(list)}
                variant={prefs.list === list ? "outline" : "ghost-muted"}
                size="icon-sm"
                aria-pressed={prefs.list === list}
                aria-label={list ? tr("목록으로 보기") : tr("격자로 보기")}
                onClick={() => change((p) => ({ ...p, list }))}
              >
                {list ? (
                  <ListIcon aria-hidden />
                ) : (
                  <span aria-hidden className="grid size-3.5 grid-cols-2 gap-0.5">
                    <i className="rounded-xs border border-current" />
                    <i className="rounded-xs border border-current" />
                    <i className="rounded-xs border border-current" />
                    <i className="rounded-xs border border-current" />
                  </span>
                )}
              </Button>
            ))}
          </div>
          {!picked && (
            <Button type="button" size="sm" disabled={busy} onClick={() => add()}>
              <PlusIcon aria-hidden />
              {tr("보고서 추가")}
            </Button>
          )}
        </div>
      </div>
      {Array.from(groups.values()).map(({ folder, items }) => {
        const collapsed = !q && filter === "all" && prefs.collapsed.includes(folder.key);
        return (
          <section key={folder.key} aria-label={folder.title} className="space-y-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                className="flex min-w-0 cursor-pointer items-center gap-2 rounded-md py-1 text-reading font-medium"
                aria-expanded={!collapsed}
                onClick={() =>
                  change((p) => ({ ...p, collapsed: toggle(p.collapsed, folder.key) }))
                }
                disabled={!!q || filter !== "all"}
              >
                <ChevronRightIcon
                  aria-hidden
                  className={
                    "size-4 shrink-0 motion-safe:transition-transform " +
                    (collapsed ? "" : "rotate-90")
                  }
                />
                <FolderIcon aria-hidden className="size-4 shrink-0" />
                <span className="truncate">{folder.title}</span>
                <span className="text-meta text-muted-foreground">{items.length}</span>
              </button>
              <span className="h-px flex-1 bg-border" />
              {!picked && folder.key !== "unfiled" && folder.key !== "samples" && (
                <Button
                  size="sm"
                  variant="ghost-muted"
                  aria-label={folder.title + " · " + tr("보고서 추가")}
                  disabled={busy}
                  onClick={() => add(folder)}
                >
                  <PlusIcon aria-hidden />
                  {tr("보고서 추가")}
                </Button>
              )}
            </div>
            {!collapsed && (
              <ul
                className={
                  prefs.list
                    ? "divide-y divide-border"
                    : "grid grid-cols-1 gap-x-5 gap-y-6 @sm/archive:grid-cols-2 @3xl/archive:grid-cols-3"
                }
              >
                {items.map((report) => {
                  const id = report.project.id;
                  return (
                    <ArchiveCard
                      key={id + ":" + report.project.revision}
                      report={report}
                      preview={preview}
                      list={prefs.list}
                      snippet={body?.get(id)}
                      star={stars.has(id)}
                      checked={!!picked?.includes(id)}
                      selecting={!!picked && !report.project.sample}
                      favorite={() => change((p) => ({ ...p, stars: toggle(p.stars, id) }))}
                      activate={() =>
                        picked && !report.project.sample
                          ? pick(toggle(picked, id))
                          : launch(report.orbit)
                      }
                      details={(loaded) => inspect({ report, loaded })}
                    />
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
      {!shown.length && (
        <p className="py-12 text-center text-sm text-muted-foreground">
          {tr("찾는 보고서가 없어요.")}
        </p>
      )}
      {info && (
        <ReviewDialog title={tr("보고서 상세")} dismiss={() => inspect(null)}>
          <Preview
            report={info.report}
            open={() => launch(info.report.orbit)}
            loaded={info.loaded}
            related={reports.filter(
              (r) =>
                info.loaded &&
                info.loaded !== "error" &&
                info.loaded.relatedProjects?.includes(r.project.id),
            )}
            openRelated={launch}
          />
          {!info.report.project.sample && (
            <Button variant="outline" onClick={() => organize([info.report.project.id])}>
              {tr("프로젝트 분류 변경")}
            </Button>
          )}
        </ReviewDialog>
      )}
      {moving && (
        <ReviewDialog withHeader title={tr("프로젝트 분류 변경")} dismiss={() => move(null)}>
          <p className="text-detail text-muted-foreground">
            {tr("분류를 바꿔도 원래 연구와의 연결은 유지돼요.")}
          </p>
          <div className="grid max-h-64 gap-1 overflow-y-auto">
            {[...options, { key: "custom", title: tr("새 보고서 모음") }].map((o) => (
              <button
                type="button"
                key={o.key}
                className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-left hover:bg-accent/50 aria-pressed:bg-accent"
                aria-pressed={target === o.key}
                onClick={() => select(o.key)}
              >
                <FolderIcon aria-hidden className="size-4 shrink-0" />
                {o.title}
                {target === o.key && <CheckIcon aria-hidden className="ms-auto size-4 shrink-0" />}
              </button>
            ))}
          </div>
          {target === "custom" && (
            <Input
              nativeInput
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              maxLength={80}
              aria-label={tr("모음 이름")}
              placeholder={tr("모음 이름")}
            />
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost-muted" onClick={() => move(null)}>
              {tr("취소")}
            </Button>
            <Button
              disabled={!chosen}
              onClick={() => {
                if (chosen) {
                  classify(moving, chosen);
                  move(null);
                  pick(null);
                  filterBy("all");
                  setQuery("");
                }
              }}
            >
              {tr("적용")}
            </Button>
          </div>
        </ReviewDialog>
      )}
    </div>
  );
}
function toggle(values: readonly string[], value: string) {
  return values.includes(value) ? values.filter((k) => k !== value) : [...values, value];
}
