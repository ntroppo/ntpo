import { findThreadSearchOccurrences } from "@ntpo/shared/threadSearch";
import { useImperativeHandle, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { formatThreadFindCount, stepThreadFindIndex } from "~/components/chat/threadFind";
import { ChevronDownIcon, ChevronUpIcon, XIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import { tr } from "./translations";
import "./ReportFind.css";

const matches = "ntpo-report-find";
const current = "ntpo-report-find-active";

function collect(paper: Element, query: string) {
  const groups: { node: Node; start: number; offsets: number[] }[] = [];
  const highlight = new Highlight();
  const walker = document.createTreeWalker(paper, NodeFilter.SHOW_TEXT);
  let total = 0;
  function range(node: Node, offset: number) {
    const hit = document.createRange();
    hit.setStart(node, offset);
    hit.setEnd(node, offset + query.length);
    return hit;
  }
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest("[hidden], [data-generated]")) continue;
    const offsets = findThreadSearchOccurrences(node.nodeValue ?? "", query);
    if (!offsets.length) continue;
    groups.push({ node, start: total, offsets });
    total += offsets.length;
    // A common letter in a large source can have millions of hits. Bound only the
    // background paint, retaining exact counts and navigation through every hit.
    for (const offset of offsets) {
      if (highlight.size >= 2000) break;
      highlight.add(range(node, offset));
    }
  }
  return {
    total,
    highlight,
    at(index: number) {
      const group = groups.findLast((entry) => entry.start <= index);
      if (!group?.node.isConnected) return;
      const offset = group.offsets[index - group.start];
      if (offset !== undefined) return range(group.node, offset);
    },
  };
}

export function ReportFind({
  pane,
  shortcut,
  panel,
}: {
  pane: RefObject<HTMLElement | null>;
  shortcut: RefObject<null | ((event: KeyboardEvent) => boolean)>;
  panel: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<ReturnType<typeof collect> | null>(null);
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const back = useRef<HTMLElement | null>(null);
  function close() {
    setOpen(false);
    setHits(null);
    const target = back.current;
    (target?.getClientRects().length ? target : pane.current)?.focus({ preventScroll: true });
  }

  useImperativeHandle(shortcut, () => (event) => {
    const escape = open && event.key === "Escape";
    if (
      !escape &&
      (event.ctrlKey === event.metaKey ||
        event.altKey ||
        event.shiftKey ||
        (event.key.toLowerCase() !== "f" && !(event.code === "KeyF" && event.key === "ㄹ")))
    )
      return false;
    const view = pane.current;
    const target = event.target instanceof HTMLElement ? event.target : document.activeElement;
    if (
      event.keyCode === 229 ||
      !CSS.highlights ||
      typeof Highlight === "undefined" ||
      !view?.clientHeight ||
      !view.clientWidth ||
      getComputedStyle(view).visibility !== "visible" ||
      view.closest("[inert], [hidden], [aria-hidden=true], [data-workspace-unavailable=true]") ||
      !target ||
      target.closest(
        "[role=alertdialog], [role=listbox], [aria-modal=true], [data-review=inspector]",
      ) ||
      (target instanceof HTMLElement && target.isContentEditable) ||
      (target !== input.current && target.closest("input, textarea, select"))
    )
      return false;
    const scope =
      view.closest("[data-workspace-area=review]") ??
      view.closest("[data-review=workbench]") ??
      view.parentElement?.parentElement;
    if (target === document.body) {
      if (document.querySelector("[aria-modal=true], dialog[open], [role=menu]")) return false;
    } else if (!scope?.contains(target)) return false;
    event.preventDefault();
    if (escape) close();
    else if (open) {
      input.current?.focus();
      input.current?.select();
    } else {
      back.current = target instanceof HTMLElement && target !== document.body ? target : view;
      setOpen(true);
    }
    return true;
  });

  // oxlint-disable-next-line ntpo/react-effect-budget -- Register ranges in the document highlight registry without changing the report selection or citation offsets.
  useLayoutEffect(() => {
    if (!hits) return;
    CSS.highlights.set(matches, hits.highlight);
    return () => {
      if (CSS.highlights.get(matches) === hits.highlight) CSS.highlights.delete(matches);
    };
  }, [hits]);

  // oxlint-disable-next-line ntpo/react-effect-budget -- Reveal the current DOM range in the reader's own scroller after the find bar has been laid out.
  useLayoutEffect(() => {
    const range = hits?.at(index);
    const view = pane.current;
    if (!range || !view) return;
    const active = new Highlight(range);
    active.priority = 1;
    CSS.highlights.set(current, active);
    const hit = range.getBoundingClientRect();
    const box = view.getBoundingClientRect();
    if (hit.top < box.top || hit.bottom > box.bottom)
      view.scrollBy({ top: hit.top - box.top - (view.clientHeight - hit.height) / 2 });
    return () => {
      if (CSS.highlights.get(current) === active) CSS.highlights.delete(current);
    };
  }, [hits, index, pane]);

  if (!open) return null;
  const total = hits?.total ?? 0;
  const step = (delta: number) => setIndex((i) => stepThreadFindIndex(i, total, delta));

  return (
    <div
      className={
        (panel ? "hidden reader:block " : "") + "w-full max-w-sm shrink-0 self-end px-2 pt-2"
      }
    >
      <InputGroup size="lg" role="search" aria-label={tr("본문에서 찾기")}>
        <InputGroupInput
          nativeInput
          autoFocus
          ref={input}
          type="search"
          size="sm"
          placeholder={tr("본문에서 찾기")}
          aria-label={tr("본문에서 찾기")}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            const paper = pane.current?.querySelector("[data-review=paper]");
            const query = event.target.value;
            setIndex(0);
            setHits(paper && query ? collect(paper, query) : null);
          }}
          onKeyDown={(event) => {
            if (
              event.key !== "Enter" ||
              event.nativeEvent.isComposing ||
              event.nativeEvent.keyCode === 229
            )
              return;
            event.preventDefault();
            step(event.shiftKey ? -1 : 1);
          }}
        />
        <InputGroupAddon align="inline-end" inset="pill">
          <span aria-live="polite" className="me-1 text-sm tabular-nums text-muted-foreground">
            {hits && formatThreadFindCount(index, total)}
          </span>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={tr("이전 결과")}
            disabled={!total}
            onClick={() => step(-1)}
          >
            <ChevronUpIcon />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={tr("다음 결과")}
            disabled={!total}
            onClick={() => step(1)}
          >
            <ChevronDownIcon />
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label={tr("찾기 닫기")} onClick={close}>
            <XIcon />
          </Button>
        </InputGroupAddon>
      </InputGroup>
    </div>
  );
}
