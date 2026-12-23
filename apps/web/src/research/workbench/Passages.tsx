import { Spinner } from "~/components/ui/spinner";
import {
  lazy,
  Suspense,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { FileTextIcon, MessageCircleQuestionIcon, XIcon } from "~/components/solar";
import { observeResize } from "~/lib/observeResize";
import { Button } from "~/components/ui/button";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { Textarea } from "~/components/ui/textarea";
import { EvidenceList } from "./ReviewStatus";
import type {
  Evidence,
  PassageNote,
  Source,
  Workspace,
} from "../../../../../packages/research-workbench-core/src/model";
import type { Writer } from "./Reader";
import { DataView } from "./DataView";
import { useReviewDraft } from "./drafts";

import { tr } from "./translations";

type Draft = Omit<PassageNote, "id"> & { id?: string };
type Props = ComponentProps<typeof DataView> & {
  data: ComponentProps<typeof DataView>["data"] & { unavailable?: boolean };
  state: Workspace;
  version: string;
  write: Writer;
  addClaim: (source: Source, text: string) => void;
  hiddenColumns: Record<string, number[]> | undefined;
  inspect: (item: Evidence) => void;
};
function label(kind: PassageNote["kind"]) {
  return kind === "question" ? tr("질문") : tr("메모");
}
function anchorKey(draft: Draft) {
  const { byteStart, byteEnd } = draft.source.locator;
  return JSON.stringify([
    draft.version,
    draft.source.file,
    byteStart,
    byteEnd,
    draft.kind,
    draft.id,
  ]);
}
const Chat = lazy(() => import("./PlanChat"));

// Reserve scroll space only at the end, so even the last line can clear a growing composer.
function reserveSpace(box: HTMLDivElement | null) {
  const pane = box?.closest<HTMLElement>("[data-review=content]");
  if (!pane || !box) return;
  let frame = 0;
  const stop = observeResize(box, () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      pane.style.paddingBottom = `calc(${box.offsetHeight}px + 2rem)`;
    });
  });
  return () => {
    cancelAnimationFrame(frame);
    stop();
    pane.style.removeProperty("padding-bottom");
  };
}
function Editor({
  draft,
  range,
  project,
  write,
  close,
}: {
  draft: Draft;
  range: Range | null;
  project: Workspace["project"];
  write: Writer;
  close: () => void;
}) {
  const [saved, remember] = useReviewDraft(project.id, "passage", anchorKey(draft));
  const [body, set] = useState(saved || draft.body);
  const [kind, changeKind] = useState(draft.kind);
  const input = useRef<HTMLTextAreaElement>(null);
  const canChat = !window.reviewBridge?.offline && !project.sample;
  // oxlint-disable-next-line ntpo/react-effect-budget -- Keep the selected range painted as keyboard focus moves into the floating composer.
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true });
    if (!range || !CSS.highlights) return;
    const mark = new Highlight(range);
    const name = "ntpo-report-passage";
    CSS.highlights.set(name, mark);
    return () => {
      if (CSS.highlights.get(name) === mark) CSS.highlights.delete(name);
    };
  }, [range]);
  const cancel = () => {
    remember("");
    close();
  };
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (saving || !body.trim()) return;
    setSaving(true);
    try {
      await write("passages.save", { ...draft, kind, body }, cancel);
    } finally {
      setSaving(false);
    }
  };
  return (
    <div
      ref={reserveSpace}
      role="dialog"
      aria-label={tr("선택한 문장")}
      className="absolute inset-x-0 bottom-4 z-20 mx-auto mb-0! flex max-h-[calc(100%-1.5rem)] w-[calc(100%-1.5rem)] max-w-xl flex-col gap-2 overflow-y-auto rounded-2xl border border-foreground/15 bg-popover p-3 text-sm font-normal tracking-normal text-popover-foreground shadow-xl sm:p-4"
      data-review="passage-editor"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        if (!saving) cancel();
      }}
    >
      <div className="flex shrink-0 items-center gap-2">
        <div className="min-w-0 flex-1 truncate border-s-2 border-info ps-2.5 text-detail text-muted-foreground">
          {draft.quote}
        </div>
        <Button
          variant="ghost-muted"
          size="icon-sm"
          aria-label={tr("닫기")}
          disabled={saving}
          onClick={cancel}
        >
          <XIcon aria-hidden />
        </Button>
      </div>
      <Textarea
        unstyled
        aria-label={label(kind)}
        ref={input}
        readOnly={saving}
        value={body}
        rows={2}
        maxLength={10000}
        placeholder={
          kind === "question" ? tr("이 문장에 질문 남기기") : tr("이 문장에 메모 남기기")
        }
        className="flex shrink-0 select-text [&_textarea]:max-h-[25dvh] [&_textarea]:min-h-14 [&_textarea]:resize-none"
        onChange={(e) => {
          set(e.target.value);
          remember(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void save();
          }
        }}
      />
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
        <ToggleGroup
          className="me-auto"
          aria-label={tr("메모 · 질문")}
          disabled={saving}
          value={[kind]}
          onValueChange={([next], details) => {
            if (next === "memo" || next === "question") {
              changeKind(next);
              if (details.event instanceof MouseEvent && details.event.detail > 0)
                input.current?.focus({ preventScroll: true });
            }
          }}
        >
          <Toggle value="memo">
            <FileTextIcon aria-hidden />
            {label("memo")}
          </Toggle>
          <Toggle value="question">
            <MessageCircleQuestionIcon aria-hidden />
            {label("question")}
          </Toggle>
        </ToggleGroup>
        <Button
          size="sm"
          variant={canChat ? "ghost-muted" : "default"}
          aria-busy={saving}
          disabled={saving || !body.trim()}
          onClick={() => void save()}
        >
          <span className={saving ? "opacity-0" : undefined}>{tr("저장")}</span>
          {saving && <Spinner aria-hidden="true" className="absolute" />}
        </Button>
        {canChat && (
          <Suspense
            fallback={
              <Button size="sm" disabled>
                {tr("AI 대화로")}
              </Button>
            }
          >
            <Chat
              project={project.linkedProjectId ?? null}
              environment={project.linkedEnvironmentId ?? null}
              quote={draft.source.file + "\n" + draft.quote}
              annotation={body}
              disabled={saving}
              transferred={cancel}
            />
          </Suspense>
        )}
      </div>
    </div>
  );
}
function Saved({
  note,
  edit,
  write,
  archived,
}: {
  note: PassageNote;
  edit: () => void;
  write: Writer;
  archived: boolean;
}) {
  const [removing, remove] = useState(false);
  return (
    <span
      className="my-2 block space-y-1 border-s-2 border-info ps-3 text-sm font-normal tracking-normal"
      data-review="passage-note"
    >
      <span className="flex flex-wrap items-center gap-1">
        <span className="font-medium">{label(note.kind)}</span>
        <span className="me-auto min-w-0 flex-1 truncate text-meta text-muted-foreground">
          {note.quote}
        </span>
        {!archived &&
          (removing ? (
            <>
              <Button variant="ghost-muted" size="compact" onClick={() => remove(false)}>
                {tr("취소")}
              </Button>
              <Button
                variant="secondary"
                size="compact"
                onClick={() => write("passages.remove", { id: note.id })}
              >
                {tr("삭제 확인")}
              </Button>
            </>
          ) : (
            <>
              <Button size="compact" variant="ghost-muted" onClick={edit}>
                {tr("수정")}
              </Button>
              <Button size="compact" variant="ghost-muted" onClick={() => remove(true)}>
                {tr("삭제")}
              </Button>
            </>
          ))}
      </span>
      <span className="block select-text whitespace-pre-wrap wrap-anywhere">{note.body}</span>
    </span>
  );
}
export function Passages({
  state,
  version,
  write,
  addClaim,
  inspect,
  hiddenColumns,
  ...props
}: Props) {
  const [active, edit] = useState<{ draft: Draft; range: Range | null } | null>(null);
  const { file, raw } = props;
  const archived = state.project.archived;
  if (file.kind !== "markdown" || props.data.unavailable) return <DataView {...props} />;
  const annotations = new Map<number, ReactNode[]>();
  function append(line: number, node: ReactNode) {
    const current = annotations.get(line);
    if (current) current.push(node);
    else annotations.set(line, [node]);
  }
  const byLine = new Map<number, Evidence[]>();
  const lines = new Map<string, number>();
  for (const c of state.claims) {
    if (
      c.version === version &&
      c.source.file === file.name &&
      c.source.locator.kind === "markdown_span"
    )
      lines.set(c.id, c.source.locator.line);
  }
  const files = state.versions.find((v) => v.id === version)?.files;
  for (const item of state.evidence) {
    const line = lines.get(item.claim);
    if (!line || item.version !== version) continue;
    const loc = item.locator;
    if (loc.kind === "csv_cell" || loc.kind === "csv_rows") {
      const sha = files?.find((f) => f.name === item.file)?.sha;
      if (!sha || hiddenColumns?.[sha]?.includes(loc.column - 1)) continue;
    }
    const existing = byLine.get(line);
    if (existing) existing.push(item);
    else byLine.set(line, [item]);
  }
  for (const [line, items] of byLine)
    append(line, <EvidenceList key="evidence" items={items} inspect={inspect} />);
  for (const note of state.passages ?? []) {
    if (note.version === version && note.source.file === file.name)
      append(
        note.source.locator.line,
        <Saved
          key={note.id}
          note={note}
          archived={archived}
          write={write}
          edit={() => edit({ draft: note, range: null })}
        />,
      );
  }
  const actions = (source: Source, text: string) => {
    const start = (kind: Draft["kind"]) => {
      if (source.locator.kind !== "markdown_span") return;
      const selection = window.getSelection();
      const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
      selection?.removeAllRanges();
      edit({
        range,
        draft: {
          version,
          source: { file: source.file, locator: source.locator },
          quote: text,
          kind,
          body: "",
        },
      });
    };
    return (
      <>
        <Button size="sm" variant="ghost" onClick={() => start("question")}>
          {tr("질문 남기기")}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => start("memo")}>
          {tr("메모 남기기")}
        </Button>
        {source.locator.kind === "markdown_span" && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              window.getSelection()?.removeAllRanges();
              addClaim(source, text);
            }}
          >
            {tr("주장으로 등록")}
          </Button>
        )}
        {props.passageActions?.(source, text)}
      </>
    );
  };
  return (
    <>
      <DataView
        {...props}
        annotations={annotations}
        passageActions={archived ? undefined : actions}
      />
      {active && !archived && (
        <Editor
          key={anchorKey(active.draft)}
          draft={active.draft}
          range={active.range}
          write={write}
          project={state.project}
          close={() => edit((current) => (current === active ? null : current))}
        />
      )}
      {raw && annotations.size > 0 && (
        <div className="mx-auto max-w-3xl">
          {Array.from(annotations, ([line, children]) => (
            <div key={line}>{children}</div>
          ))}
        </div>
      )}
    </>
  );
}
