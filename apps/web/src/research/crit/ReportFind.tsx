import type { ProjectId, ResearchReview } from "@ntpo/contracts";
import { useRef, useState } from "react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { useResearch } from "../context";
import { useResearchLocale, useResearchText } from "../i18n";

export type Passage = {
  round: number;
  version: number;
  digest: string;
  line: number;
  section: boolean;
  excerpt: string;
};
export function focusPassage(node: HTMLElement | null) {
  if (!node) return;
  node.focus({ preventScroll: true });
  node.scrollIntoView({ block: "center" });
}

export function ReportFind({
  projectId,
  review,
  jump,
}: {
  projectId: ProjectId;
  review: ResearchReview;
  jump: (hit: Passage | null) => void;
}) {
  const { calls } = useResearch();
  const ko = useResearchLocale() === "ko";
  const text = useResearchText();
  const [query, edit] = useState("");
  const [hits, show] = useState<Passage[] | null>(null);
  const [busy, wait] = useState(false);
  const [partial, warn] = useState(false);
  const current = useRef(0);
  const [open, setOpen] = useState(false);
  const { reportId } = review;
  const search = async (form: HTMLFormElement) => {
    const needle = query.trim();
    if (!needle || busy) return;
    const ticket = ++current.current;
    const stale = () => !form.isConnected || ticket !== current.current;
    wait(true);
    show(null);
    warn(false);
    jump(null);
    try {
      const response = await calls.reportSearch({ projectId, reportId, query: needle });
      if (stale()) return;
      if (!response.ok) {
        warn(true);
        show([]);
      } else {
        show([...response.value.hits]);
        warn(response.value.truncated);
      }
    } catch {
      if (!stale()) {
        warn(true);
        show([]);
      }
    }
    if (!stale()) wait(false);
  };
  return (
    <section className="text-sm">
      <Button
        variant="ghost-muted"
        size="compact"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {ko ? "버전별 본문 검색" : "Search report versions"}
      </Button>
      <div hidden={!open}>
        <form
          className="my-2 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void search(event.currentTarget);
          }}
        >
          <Input
            type="search"
            size="compact"
            maxLength={160}
            aria-label={ko ? "보고서 본문 검색" : "Search report text"}
            placeholder={ko ? "이 보고서의 최근 30개 버전" : "Last 30 reviewed versions"}
            value={query}
            onChange={(e) => {
              current.current++;
              wait(false);
              show(null);
              warn(false);
              jump(null);
              edit(e.target.value);
            }}
          />
          <Button type="submit" size="compact" variant="outline" disabled={!query.trim() || busy}>
            {busy ? (ko ? "찾는 중…" : "Searching…") : ko ? "본문 찾기" : "Find text"}
          </Button>
        </form>
        {partial && (
          <p role="status">
            {ko
              ? "일부 버전을 읽지 못했거나 검색 한도에 도달했어요."
              : "Some versions were unavailable or the search limit was reached."}
          </p>
        )}
        {hits?.length === 0 && (
          <p role="status">
            {ko ? "읽은 버전에서 일치하는 내용이 없어요." : "No matches in the versions read."}
          </p>
        )}
        <div className="max-h-44 overflow-auto">
          {hits?.map((hit) => (
            <button
              type="button"
              key={hit.version + "-" + hit.line}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-muted focus-visible:ring-1 focus-visible:ring-inset"
              onClick={() => jump(hit)}
            >
              <span className="shrink-0 text-info-foreground">
                {text.versionLabel(hit.version)} ·{" "}
                {hit.section
                  ? ko
                    ? hit.line + "항"
                    : "Section " + hit.line
                  : ko
                    ? hit.line + "행"
                    : "Line " + hit.line}
              </span>
              <span className="truncate">{hit.excerpt}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
