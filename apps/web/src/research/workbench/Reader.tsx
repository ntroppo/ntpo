import { Checkbox } from "~/components/ui/checkbox";
import { useStableCallback } from "~/hooks/useStableCallback";
import {
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubTrigger,
  MenuSubPopup,
  MenuRadioGroup,
  MenuRadioItem,
} from "~/components/ui/menu";
import { createPortal } from "react-dom";
import { CombinedTables } from "./CombinedTables";
import { ReportFind } from "./ReportFind";
import { ReviewMenu } from "./ReviewMenu";
import { Passages } from "./Passages";
import { CheckIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { tr } from "./translations";

import {
  lazy,
  Suspense,
  useState,
  useRef,
  useEffect,
  useEffectEvent,
  useId,
  useImperativeHandle,
  type ReactNode,
  type RefObject,
} from "react";
import type {
  DocumentData,
  Source,
  Workspace,
  Resume,
  Version,
} from "../../../../../packages/research-workbench-core/src/model.ts";
import {
  cellTitle,
  emptyResume,
  type Claim,
} from "../../../../../packages/research-workbench-core/src/model.ts";
import { numeric } from "../../../../../packages/research-workbench-core/src/locators.ts";
import type {
  Link,
  ResearchLoopOrbit,
} from "../../../../../packages/research-workbench-core/src/loop.ts";
import { useResumeSave } from "./useResumeSave";
import type { Input as Payload, Run } from "./client";
import { CsvSelection } from "./CsvSelection";
import { Inspector } from "./Inspector";
import { ReviewDialog } from "./ReviewDialog";
import { buildVersionDiff, VersionDiffDialog, type VersionDiffResult } from "./VersionDiff";

const SelectionChat = lazy(() => import("./PlanChat"));
export type Props = {
  state: Workspace;
  orbit: ResearchLoopOrbit | undefined;
  destination: Link | null;
  run: Run;
  flush: RefObject<null | (() => Promise<boolean>)>;
  toolbarHost?: HTMLDivElement | null;
  projectActions?: ReactNode;
  reportMenu?: ReactNode;
  task: (fn: () => Promise<unknown>) => Promise<void>;
  refresh: () => Promise<void>;
  warn: (s: string) => void;
  notify: (s: string, durationMs?: number) => void;
  watchNotice?: ReactNode;
  onNew: () => void;
};
export type Writer = (
  method: string,
  input: Payload,
  success?: (value: string) => void,
) => void | Promise<void>;
function opensReview(link: Link) {
  return (
    ["compare", "decisions", "replies"].includes(link.panel) ||
    (link.panel === "read" && !!link.claimId)
  );
}

export function Reader(props: Props) {
  const { state, run, task, refresh, notify, flush } = props;
  const { project, versions } = state;
  const [resume, set] = useState<Resume>(() => {
    const saved = state.resume ?? emptyResume;
    const initial = versions.find((v) => v.id === saved.version) ?? versions.at(-1);
    const primary =
      initial?.files.find((f) => f.kind === "markdown") ??
      initial?.files.find((f) => f.kind === "csv");
    if (!primary) return saved;
    return { ...saved, file: primary.name, scroll: 0 };
  });
  const [expanded, expand] = useState("");
  const version = versions.find((v) => v.id === resume.version) ?? versions.at(-1);
  const article = version?.files.find((f) => f.kind === "markdown");
  const csv = version?.files.find((f) => f.kind === "csv");
  const selectedFile = version?.files.find((f) => f.name === resume.file);
  const file =
    selectedFile && selectedFile.kind !== "csv"
      ? selectedFile
      : (article ?? csv ?? version?.files[0]);
  const combined = !!csv && (file === article || file?.kind === "csv");
  const [raw, setRaw] = useState(false);
  const readPassage = useRef<null | (() => { source: Source; text: string } | null)>(null);
  const restored =
    resume.selection?.source.locator.kind === "markdown_span" ? null : resume.selection;
  const [source, select] = useState<Source | null>(restored?.source ?? null),
    [snippet, show] = useState(restored?.snippet ?? ""),
    [data, load] = useState<(DocumentData & { unavailable?: boolean }) | null>(null);
  const [linkTarget, offerLink] = useState("");

  const [requested, requestStep] = useState<Link | null>(props.destination);
  const [diffOpen, showDiff] = useState(false);
  const [diffLoading, setDiffLoading] = useState(false);
  const claims = state.claims.filter((c) => c.version === version?.id);
  const claim = claims.find((c) => c.id === resume.claim);
  const [reviewed, markReviewed] = useState("");
  const [reviewOpen, setReviewOpen] = useState(resume.reviewOpen === true),
    [search, find] = useState(false),
    [query, ask] = useState(""),
    [matches, results] = useState<{ version_id: string; target_id: string; snippet: string }[]>([]);
  const panel = reviewOpen && !!claim;
  const [difference, diff] = useState<VersionDiffResult | null>(null);
  const pane = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null);
  const reportFind = useRef<null | ((event: KeyboardEvent) => boolean)>(null);
  const { getDraft, schedule, persist, failed } = useResumeSave(project.archived, run, props.warn);
  const focus = useRef<HTMLElement | null>(null);
  const rememberFocus = useStableCallback((from: HTMLElement | null) => {
    focus.current = from;
  });
  const menuButton = useRef<HTMLButtonElement>(null);
  const exporter = useRef<null | (() => void)>(null);
  const reviewId = useId();
  function update(patch: Partial<Resume>) {
    const next = { ...resume, ...getDraft(), ...patch };
    if (patch.claim !== undefined && patch.claim !== resume.claim) {
      requestStep(null);
      offerLink("");
      next.note = next.notes?.[patch.claim] ?? "";
    }
    if (patch.note !== undefined && next.claim)
      next.notes = { ...next.notes, [next.claim]: patch.note };
    set(next);
    schedule(next);
  }
  useImperativeHandle(flush, () => persist);
  const toggle = useStableCallback((open: boolean) => {
    setReviewOpen(open);
    if (window.reviewBridge?.offline && open !== reviewOpen) update({ reviewOpen: open });
  });
  // oxlint-disable-next-line ntpo/react-effect-budget -- Flush the latest edit before routing away or a native close.
  useEffect(() => {
    const stop = (e: BeforeUnloadEvent) => {
      if (getDraft()) {
        e.preventDefault();
        void persist();
      }
    };
    window.addEventListener("beforeunload", stop);
    return () => {
      window.removeEventListener("beforeunload", stop);
    };
  });
  function clearSelection() {
    if (
      source?.locator.kind === "csv_cell" &&
      document.activeElement?.closest('[data-review="selection"]')
    ) {
      const cell = pane.current?.querySelector<HTMLElement>(
        '[data-review="gridbox"] [aria-current="true"]',
      );
      (cell ?? pane.current)?.focus({ preventScroll: true });
    }
    window.getSelection()?.removeAllRanges();
    select(null);
    show("");
    offerLink("");
    update({ selection: null });
  }
  const dismissSelection = useEffectEvent(() => {
    if (readPassage.current?.()) {
      window.getSelection()?.removeAllRanges();
      return true;
    }
    if (!source || !snippet) return false;
    clearSelection();
    return true;
  });
  const read = useEffectEvent((version: string, file: string) =>
    combined && !article
      ? Promise.resolve<DocumentData>({ text: "" })
      : run<DocumentData>("document", { version, file }),
  );
  const savedScroll = useEffectEvent(() => resume.scroll);
  const waitingForTables = useRef(false);
  const restore = () => {
    if (pane.current) pane.current.scrollTop = resume.scroll;
  };
  const filename = file?.name,
    versionId = version?.id;
  const waitsForTables = combined;
  // oxlint-disable-next-line ntpo/react-effect-budget -- Discard stale file reads and restore scroll only after content is ready.
  useEffect(() => {
    let live = true;
    if (filename && versionId)
      void read(versionId, filename)
        .then((result) => {
          if (!live) return;
          waitingForTables.current = waitsForTables;
          load(result);
          requestAnimationFrame(() => {
            if (live && pane.current) pane.current.scrollTop = savedScroll();
          });
        })
        .catch(() => {
          if (live) load({ text: tr("사본을 열 수 없어요."), unavailable: true });
        });
    return () => {
      live = false;
    };
  }, [filename, versionId, pane, waitsForTables]);
  // oxlint-disable-next-line ntpo/react-effect-budget -- Return focus and preserve the active reading context when the inspector is dismissed.
  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      if (
        e.isComposing ||
        e.keyCode === 229 ||
        e.defaultPrevented ||
        (e.target instanceof Element && e.target.closest('[role="dialog"],[role="menu"]'))
      )
        return;
      if (reportFind.current?.(e)) return;
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        find(true);
        requestAnimationFrame(() => input.current?.focus());
      }
      if (e.key === "Escape" || (e.altKey && e.key === "ArrowLeft" && panel)) {
        if (diffOpen || search) return;
        if (!panel) {
          if (dismissSelection()) e.preventDefault();
          return;
        }
        e.preventDefault();
        toggle(false);
        const back = focus.current;
        requestAnimationFrame(() => {
          if (back && back !== document.body && back.getClientRects().length)
            back.focus({ preventScroll: true });
          else menuButton.current?.focus({ preventScroll: true });
        });
      }
    };
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  }, [panel, diffOpen, search, toggle]);
  function showDocument(sourceMode = false) {
    setRaw(sourceMode);
    if (!pane.current?.getClientRects().length) toggle(false);
  }
  function changeVersion(v: Version, claim = "", targetFile?: string) {
    showDocument();
    expand(v.files.find((f) => f.kind === "csv" && f.name === targetFile)?.name ?? "");
    markReviewed(claim);
    if (v.id !== version?.id || (targetFile && !combined && targetFile !== file?.name)) {
      load(null);
    }
    requestStep(null);
    select(null);
    show("");
    diff(null);
    update({
      ...emptyResume,
      version: v.id,
      claim,
      file:
        targetFile ?? v.files.find((f) => f.kind === "markdown")?.name ?? v.files[0]?.name ?? "",
      selection: null,
      draft: state.claims.find((c) => c.id === claim)?.text ?? "",
    });
  }
  function openDiff(version: Version | undefined, base = version?.parent) {
    if (!version?.parent) return;
    showDiff(true);
    setDiffLoading(true);
    void task(async () => {
      try {
        const old = versions.find((v) => v.id === base);
        if (!old) return;
        const result = await buildVersionDiff(old, version, state, (versionId, fileName) =>
          run<DocumentData>("document", { file: fileName, version: versionId }),
        );
        diff(result);
        if (
          !project.archived &&
          !!version.changed?.length &&
          version.id === versions.at(-1)?.id &&
          project.acknowledgedVersion !== version.id
        ) {
          if (await persist()) {
            await run("projects.ackDiff", { version: version.id });
            await refresh();
          }
        }
      } finally {
        setDiffLoading(false);
      }
    });
  }

  const [target, point] = useState<Link | null>(props.destination);
  const [selectedComparison, focusComparison] = useState("");
  const aim = useEffectEvent((link: Link) => {
    const v = versions.find((v) => v.id === link.versionId);
    if (!v || !version) return;
    const id = state.claims.find((c) => c.id === link.claimId && c.version === v.id)?.id ?? "";
    if (v.id !== version.id || (id && id !== resume.claim)) changeVersion(v, id);
    focusComparison(link.comparisonId ?? "");

    requestStep(link);
    if (link.panel === "diff") openDiff(v);
    else showDiff(false);
    toggle(opensReview(link));
  });
  // oxlint-disable-next-line ntpo/react-effect-budget -- Select the requested version before locating controls mounted by the inspector.
  useEffect(() => {
    if (!target) return;
    const frame = requestAnimationFrame(() => aim(target));
    return () => cancelAnimationFrame(frame);
  }, [target]);
  const reveal = useEffectEvent((link: Link) => {
    const id =
      link.panel === "replies"
        ? "reply-" + link.questionId
        : link.panel === "read" && link.claimId
          ? reviewId
          : "jump-" + link.panel;
    const node = document.getElementById(id);
    // A deep link can finish loading after the user has already focused a control inside it.
    if (node && !node.contains(document.activeElement)) {
      node.focus({ preventScroll: true });
      node.scrollIntoView({ block: link.panel === "compare" ? "start" : "center" });
    }
    point(null);
  });
  // oxlint-disable-next-line ntpo/react-effect-budget -- Wait for file and panel layout before focusing a deep link.
  useEffect(() => {
    if (
      !target ||
      !data ||
      target.versionId !== versionId ||
      (opensReview(target) && !panel) ||
      (target.comparisonId && target.comparisonId !== selectedComparison) ||
      (target.panel !== "diff" && target.claimId && target.claimId !== resume.claim)
    )
      return;
    const frame = requestAnimationFrame(() => reveal(target));
    return () => cancelAnimationFrame(frame);
  }, [data, target, versionId, resume.claim, panel, selectedComparison]);
  // The integrated reader shares the project title bar. Standalone readers use the same controls.
  // oxlint-disable-next-line ntpo/react-effect-budget -- Bring explicitly requested tools into view below the document, without moving deep links.
  useEffect(() => {
    if (panel) document.getElementById(reviewId)?.scrollIntoView({ block: "nearest" });
  }, [panel, reviewId]);
  const toolbar = (tools: ReactNode) => {
    const bar = (
      <div data-review="bar" className="flex shrink-0 items-center gap-0.5 sm:gap-1.5">
        {tools}
      </div>
    );
    return props.toolbarHost === undefined
      ? bar
      : props.toolbarHost
        ? createPortal(bar, props.toolbarHost)
        : null;
  };
  if (!file || !version)
    return (
      <>
        {props.projectActions && toolbar(<ReviewMenu>{props.projectActions}</ReviewMenu>)}
        <p className="text-sm leading-relaxed text-muted-foreground">{tr("자료가 없어요.")}</p>
      </>
    );
  const changeFile = (name: string) => {
    showDocument();
    if (raw && name === file.name) return;
    const selectedCsv = version.files.find((f) => f.kind === "csv" && f.name === name);
    expand(selectedCsv?.name ?? "");
    const nextFile = selectedCsv ? (article ?? csv) : version.files.find((f) => f.name === name);
    if (file.name !== nextFile?.name) {
      load(null);
    } else if (!selectedCsv && pane.current) pane.current.scrollTop = 0;
    requestStep(null);
    if (selectedCsv && source?.file === name) {
      update({ file: name, scroll: 0 });
      return;
    }
    select(null);
    show("");
    update({ file: name, scroll: 0, filter: "", selection: null });
  };
  const newest = versions.at(-1)?.id;
  const combinedOpen = combined && !raw && !expanded;
  const sourceMenu = (
    <>
      {combined && article && (
        <MenuItem density="touch" onClick={() => changeFile(article.name)}>
          {tr("통합 보고서")}
          {combinedOpen && <CheckIcon aria-hidden className="ms-auto" />}
        </MenuItem>
      )}
      {file.kind === "markdown" && (
        <>
          <MenuItem density="touch" onClick={() => showDocument(!raw)}>
            {raw ? tr("읽기로 돌아가기") : tr("원문 보기")}
          </MenuItem>
          <MenuSeparator />
        </>
      )}
      {version.files.map((f) => (
        <MenuItem density="touch" key={f.name} onClick={() => changeFile(f.name)}>
          <span className="min-w-0 wrap-anywhere">{f.name}</span>
          {!combinedOpen && (expanded ? expanded === f.name : file === f) && (
            <CheckIcon aria-hidden className="ms-auto" />
          )}
        </MenuItem>
      ))}
    </>
  );
  const write: Writer = (method, params, success) =>
    task(async () => {
      if (!(await persist())) return;
      const value = await run<string>(method, { version: version.id, claim: claim?.id, ...params });
      if (method === "comparisons.check") focusComparison("");
      if (method === "claims.link") offerLink("");
      if (method === "passages.save")
        notify(
          params.kind === "question" ? tr("✓ 질문을 저장했어요.") : tr("✓ 메모를 저장했어요."),
          1800,
        );
      success?.(value);
      await refresh();
    });
  const evidence = (s: Source, t: string, selected = true) => {
    offerLink(selected ? (claim?.id ?? "") : "");
    select(s);
    show(t);
    update({ file: s.file, selection: { source: s, snippet: t } });
    focus.current = document.activeElement as HTMLElement;
  };
  const { linkedEnvironmentId, linkedProjectId } = project;
  const askSelection =
    !window.reviewBridge?.offline &&
    !project.sample &&
    !project.archived &&
    linkedEnvironmentId &&
    linkedProjectId
      ? (file: string, text: string, closeMenu?: () => void) => (
          <Suspense fallback={null}>
            <SelectionChat
              project={linkedProjectId}
              environment={linkedEnvironmentId}
              closeMenu={closeMenu}
              quote={file + "\n" + text}
            />
          </Suspense>
        )
      : undefined;
  const linkPassage = !project.archived && claim && (panel || reviewed === claim.id);
  const passageActions =
    askSelection || linkPassage
      ? (s: Source, text: string) => (
          <>
            {askSelection?.(s.file, text)}
            {linkPassage && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  evidence(s, text);
                  requestStep({ panel: "read", versionId: version.id });
                  toggle(true);
                }}
              >
                {tr("근거 연결")}
              </Button>
            )}
          </>
        )
      : undefined;
  const reviewSelection =
    claim && !project.archived
      ? (action: "read" | "replies", trigger: HTMLElement | null) => {
          rememberFocus(trigger);
          if (action === "read") {
            offerLink(claim.id);
            requestStep({ panel: "read", versionId: version.id });
          } else {
            requestStep({ panel: "replies", versionId: version.id, claimId: claim.id });
          }
          toggle(true);
        }
      : undefined;
  const masked =
    (source?.locator.kind === "csv_cell" || source?.locator.kind === "csv_rows") &&
    resume.hidden?.[version.files.find((f) => f.name === source.file)?.sha ?? file.sha]?.includes(
      source.locator.column - 1,
    );
  const observe = (from: HTMLElement, header?: string) => {
    if (source?.locator.kind !== "csv_cell") return;
    const { record, column } = source.locator;
    const file = source.file;
    write("claims.observeCell", { file, record, column }, (id) => {
      rememberFocus(from);
      requestStep(null);
      markReviewed(id);
      offerLink("");
      if (resume.claim !== id)
        update({ claim: id, draft: cellTitle(file, record, column, header) });
      toggle(true);
    });
  };
  const addClaim = (s: Source, text: string) =>
    write("claims.create", { source: s, text, kind: "observation" }, (id) => {
      requestStep(null);
      markReviewed(id);
      offerLink("");
      update({ claim: id, draft: text.trim() });
      toggle(true);
    });
  const openClaim = (target: Claim, from: HTMLElement | null) => {
    focus.current = from;
    requestStep(null);
    markReviewed(target.id);
    if (target.id !== resume.claim) update({ claim: target.id, draft: target.text });
    toggle(true);
  };
  const showSource = (s: Source, t: string) => {
    showDocument();
    const targetCsv = version.files.find((f) => f.name === s.file && f.kind === "csv");
    expand(targetCsv?.name ?? "");
    if (s.file !== file.name && !(targetCsv && combined)) {
      load(null);
    }
    update({ file: s.file, filter: "" });
    evidence(s, t, false);
  };
  const renderArticle = (
    inserts?: ReadonlyMap<number, ReactNode>,
    displayFile = file,
    content = data,
  ) => (
    <>
      {snippet &&
        source &&
        source.file === displayFile.name &&
        source.locator.kind !== "markdown_span" &&
        !masked && (
          <div
            role="group"
            aria-label={tr("선택한 부분")}
            data-review="selection"
            className="sticky top-0 z-10 mx-auto flex max-w-3xl flex-wrap items-center gap-2 border-b border-border bg-card py-2"
          >
            {source.locator.kind === "csv_cell" ? (
              <CsvSelection
                file={source.file}
                record={source.locator.record}
                column={source.locator.column}
                name={content?.rows?.[0]?.[source.locator.column - 1]}
                value={snippet}
                ask={askSelection}
                observe={
                  !project.archived &&
                  source.locator.record > 1 &&
                  numeric(snippet).kind === "number"
                    ? observe
                    : undefined
                }
                review={reviewSelection}
                clear={clearSelection}
              />
            ) : (
              <>
                <span className="min-w-0 flex-1 truncate text-sm text-secondary-ink">
                  {snippet}
                </span>
                {askSelection?.(source.file, snippet)}
                {reviewSelection && (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={(event) => reviewSelection("read", event.currentTarget)}
                    >
                      {tr("근거 연결")}
                    </Button>
                    <Button
                      size="compact"
                      variant="ghost-muted"
                      onClick={(event) => reviewSelection("replies", event.currentTarget)}
                    >
                      {tr("메모 · 질문")}
                    </Button>
                  </>
                )}
                <Button variant="ghost-muted" size="compact" onClick={clearSelection}>
                  {tr("선택 해제")}
                </Button>
              </>
            )}
          </div>
        )}
      {content && (
        <Passages
          state={state}
          version={version.id}
          write={write}
          addClaim={addClaim}
          hiddenColumns={resume.hidden}
          inspect={(item) =>
            void task(async () => {
              const checked = await run<{ text: string; source: Source }>("evidence.resolve", {
                id: item.id,
              });
              showSource(checked.source, checked.text);
            })
          }
          raw={raw}
          {...(displayFile.kind === "markdown" ? { readPassage } : {})}
          inserts={inserts}
          key={
            version.id +
            displayFile.name +
            (source?.locator.kind === "json_pointer" || source?.locator.kind === "image_region"
              ? JSON.stringify(source.locator)
              : "")
          }
          data={content}
          file={displayFile}
          filter={resume.filter}
          setFilter={(filter) => update({ filter })}
          select={evidence}
          selected={source?.file === displayFile.name ? source.locator : null}
          passageActions={content.unavailable ? undefined : passageActions}
          hidden={resume.hidden?.[displayFile.sha] ?? []}
          hide={(columns) => update({ hidden: { ...resume.hidden, [displayFile.sha]: columns } })}
        />
      )}
    </>
  );

  return (
    <>
      {props.watchNotice}
      {toolbar(
        <>
          {version.id !== newest && (
            <span
              role="status"
              className="whitespace-nowrap text-sm font-medium text-warning-foreground"
            >
              <span className="max-sm:sr-only">
                {tr("버전")} {version.seq}
              </span>
              <span aria-hidden className="sm:hidden">
                v{version.seq}
              </span>
            </span>
          )}
          <ReviewMenu
            trigger={menuButton}
            selection={
              file.kind === "markdown" && data && !data.unavailable
                ? {
                    read: readPassage,
                    document: data,
                    version: version.id,
                    file: file.name,
                    raw,
                    copy: (text) =>
                      void task(async () => {
                        const copied = await run<boolean>("draft.copy", { text }).catch(
                          () => false,
                        );
                        if (copied) notify(tr("클립보드에 복사했어요."), 2200);
                        else props.warn(tr("클립보드에 복사하지 못했어요."));
                      }),
                  }
                : undefined
            }
          >
            {props.reportMenu}
            <MenuSub>
              <MenuSubTrigger>{tr("자료 보기")}</MenuSubTrigger>
              <MenuSubPopup>{sourceMenu}</MenuSubPopup>
            </MenuSub>
            <MenuSeparator />
            <MenuItem onClick={() => find(true)}>{tr("검색")}</MenuItem>
            {!panel && claims.length > 0 && (
              <MenuItem
                aria-controls={reviewId}
                onClick={() => {
                  const current = claim ?? claims[0];
                  if (current) openClaim(current, menuButton.current);
                }}
              >
                {tr("검토")}
              </MenuItem>
            )}
            {(waitsForTables || versions.length > 1 || !project.archived) && <MenuSeparator />}
            {versions.length > 1 && (
              <MenuSub>
                <MenuSubTrigger>
                  {tr("버전")} {version.seq}
                </MenuSubTrigger>
                <MenuSubPopup>
                  <MenuRadioGroup
                    value={version.id}
                    onValueChange={(selected) => {
                      const next = versions.find((item) => item.id === selected);
                      if (next && next !== version) changeVersion(next);
                    }}
                  >
                    {versions.map((item) => (
                      <MenuRadioItem
                        closeOnClick
                        selectionStyle="check"
                        key={item.id}
                        value={item.id}
                      >
                        {versionLabel(item, item.id === newest)}
                      </MenuRadioItem>
                    ))}
                  </MenuRadioGroup>
                </MenuSubPopup>
              </MenuSub>
            )}
            {version.parent && (
              <MenuItem onClick={() => openDiff(version)}>{tr("변경점 비교")}</MenuItem>
            )}
            {waitsForTables && (
              <MenuItem
                onClick={() =>
                  exporter.current
                    ? exporter.current()
                    : notify(tr("표 분석이 끝나면 저장할 수 있어요."))
                }
              >
                {tr("보고서 저장 (Markdown)")}
              </MenuItem>
            )}
            {!project.archived && (!project.sample || versions.length === 1) && (
              <MenuItem
                title={tr("고친 보고서나 자료를 올리면 달라진 점을 확인할 수 있어요.")}
                onClick={props.onNew}
              >
                {project.sample ? tr("다음 버전 열기") : tr("수정본 올리기")}
              </MenuItem>
            )}
            {props.projectActions && (
              <>
                <MenuSeparator />
                {props.projectActions}
              </>
            )}
          </ReviewMenu>
        </>,
      )}
      {failed && (
        <div
          role="alert"
          data-review="alert"
          className="flex flex-wrap items-center gap-2 rounded-lg border border-border border-l-2 border-l-destructive bg-popover px-4 py-2 text-foreground shadow-sm"
        >
          <span className="min-w-0 flex-1">
            {failed} {tr("저장 실패 · 전환을 멈췄어요.")}
          </span>
          <Button variant="outline" size="sm" onClick={() => void persist()}>
            {tr("재시도")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void run("draft.copy", { text: resume.draft + "\n" + resume.note })}
          >
            {tr("초안 복사")}
          </Button>
        </div>
      )}

      {search && (
        <ReviewDialog withHeader title={tr("검색")} dismiss={() => find(false)}>
          <div data-review="search" className="space-y-3">
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                void task(async () =>
                  results(
                    await run("search", {
                      query,
                      history: !!form.get("history"),
                      archived: project.archived,
                    }),
                  ),
                );
              }}
            >
              <Input
                nativeInput
                size="sm"
                ref={input}
                autoFocus
                placeholder={tr("이 프로젝트에서 검색")}
                value={query}
                onChange={(e) => ask(e.target.value)}
              />
              <label className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                <Checkbox name="history" />
                {tr("지난 기록 포함")}
              </label>
              <Button type="submit" variant="outline" size="sm">
                {tr("찾기")}
              </Button>
            </form>
            {matches.length > 0 && (
              <div className="space-y-1">
                {matches.map((m) => (
                  <Button
                    variant="ghost"
                    size="sm-multiline"
                    className="w-full justify-start text-left"
                    key={m.version_id + m.target_id + m.snippet}
                    onClick={() => {
                      const v = versions.find((x) => x.id === m.version_id);
                      if (v) {
                        const selectedClaim = state.claims.some(
                          (c) => c.id === m.target_id && c.version === v.id,
                        )
                          ? m.target_id
                          : "";
                        changeVersion(
                          v,
                          selectedClaim,
                          v.files.find((f) => f.kind === "csv" && "csv:" + f.name === m.target_id)
                            ?.name,
                        );
                        toggle(!!selectedClaim);
                      }
                      find(false);
                    }}
                  >
                    {m.target_id.startsWith("csv:") && <strong>{m.target_id.slice(4)} · </strong>}
                    {m.snippet}
                  </Button>
                ))}
              </div>
            )}
          </div>
        </ReviewDialog>
      )}
      {version.parent && diffOpen && (
        <VersionDiffDialog
          diff={difference}
          loading={diffLoading}
          dismiss={() => showDiff(false)}
          bases={versions.filter((v) => v.seq < version.seq)}
          onBase={(id) => openDiff(version, id)}
          onSelectClaim={(id) => {
            const targetClaim = state.claims.find((c) => c.id === id);
            const sourceVersion = versions.find((v) => v.id === targetClaim?.version);
            if (!targetClaim || !sourceVersion) return;
            changeVersion(sourceVersion, id, targetClaim.source.file);
            toggle(true);
          }}
        />
      )}
      {file.kind === "markdown" &&
        !expanded &&
        data &&
        !data.unavailable &&
        !search &&
        !diffOpen && (
          <ReportFind
            key={JSON.stringify([version.id, file.name, raw])}
            pane={pane}
            shortcut={reportFind}
            panel={panel}
          />
        )}
      <div data-review="workspace" className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <section
          data-review="content"
          className="scrollbar-gutter-both min-h-0 min-w-0 flex-1 space-y-5 overflow-y-auto px-5 py-6 reader-wide:px-8"
          id="jump-read"
          tabIndex={-1}
          ref={pane}
          onScroll={(e) => {
            if (data && !waitingForTables.current && e.currentTarget.scrollTop !== resume.scroll)
              update({ scroll: e.currentTarget.scrollTop });
          }}
        >
          {waitsForTables && data ? (
            <CombinedTables
              render={(inserts) => (
                <>
                  {(!article || !/^# /mu.test(data.text)) && (
                    <h1 className="mx-auto w-full max-w-3xl text-page font-semibold wrap-anywhere">
                      {project.name}
                    </h1>
                  )}
                  {article && renderArticle(inserts)}
                </>
              )}
              expanded={expanded}
              onExpand={(name) => {
                if (name) changeFile(name);
                else {
                  expand("");
                  select(null);
                  show("");
                  update({ file: file.name, selection: null, filter: "", scroll: 0 });
                }
              }}
              renderTable={(sourceFile, contents) => renderArticle(undefined, sourceFile, contents)}
              onPoint={(name, record, column) =>
                void task(async () => {
                  const table = await run<DocumentData>("document", {
                    version: version.id,
                    file: name,
                  });
                  const cell = table.rows?.[record - 1]?.[column - 1];
                  if (cell !== undefined)
                    showSource({ file: name, locator: { kind: "csv_cell", record, column } }, cell);
                })
              }
              claims={claims}
              comparisons={state.comparisons}
              key={version.id}
              body={article ? data.text : "# " + project.name.replace(/[\r\n]/gu, " ")}
              version={version}
              run={run}
              hidden={resume.hidden}
              notify={notify}
              exporter={exporter}
              ready={() => {
                if (waitingForTables.current) {
                  waitingForTables.current = false;
                  restore();
                }
              }}
            />
          ) : (
            renderArticle()
          )}
          <section
            data-review="inspector"
            id={reviewId}
            tabIndex={-1}
            hidden={!panel}
            className="mx-auto w-full min-w-0 max-w-3xl border-t border-border break-keep"
          >
            {claim && (
              <Inspector
                requested={requested}
                key={version.id + resume.claim}
                {...props}
                selectedComparison={selectedComparison}
                write={write}
                version={version}
                claim={claim}
                close={() => {
                  toggle(false);
                  const back = focus.current;
                  requestAnimationFrame(() => (back?.getClientRects().length ? back : menuButton.current)?.focus({ preventScroll: true }));
                }}
                source={!masked && linkTarget === claim.id ? source : null}
                resume={resume}
                update={update}
                onSource={showSource}
              />
            )}
          </section>
        </section>
      </div>
    </>
  );
}
const versionLabel = (v: Version, newest: boolean) =>
  [tr("버전") + " " + v.seq, v.created.slice(5, 10).replace("-", "/"), newest ? tr("최신") : ""].filter(Boolean).join(" · ");
