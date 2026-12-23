import { useContext, useEffect, useState } from "react";
import { RegistryContext } from "@effect/atom-react";
import type { EnvironmentId, ResearchMemoryHit } from "@ntpo/contracts";
import { Link } from "@tanstack/react-router";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { environmentResearchClient } from "../environmentClient";
import { useResearchLocale } from "../i18n";
import { tr } from "../workbench/translations";

type Matches = { query: string; environmentId: EnvironmentId; hits: readonly ResearchMemoryHit[] };

const kindLabels = {
  result: ["결과", "Result"],
  decision: ["결정", "Decision"],
  report: ["보고서", "Report"],
} as const;

export const formatResearchCitation = (hit: ResearchMemoryHit) => {
  const summary = hit.text.replace(/\s+/gu, " ").trim();
  return `[${hit.projectTitle} · ${hit.id}] ${summary.length > 160 ? summary.slice(0, 159) + "…" : summary}`;
};

export function PastResearch({
  environmentId,
  question,
  openStudy,
  onCite,
}: {
  environmentId: EnvironmentId;
  question: string;
  openStudy: (hit: ResearchMemoryHit) => boolean;
  onCite?: (hit: ResearchMemoryHit) => void;
}) {
  const registry = useContext(RegistryContext);
  const ko = useResearchLocale() === "ko";
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const { copyToClipboard, isCopied } = useCopyToClipboard<string>({
    target: "research citation",
    onCopy: setCopiedKey,
  });
  const query = question.trim().slice(0, 500).trim();
  const [matches, setMatches] = useState<Matches | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  // oxlint-disable-next-line ntpo/react-effect-budget -- Debounce local reads and discard replies for an earlier question or desktop.
  useEffect(() => {
    if (!query) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void environmentResearchClient(registry, environmentId)
        .memorySearch({ query, limit: 3 })
        .then((result) => {
          if (active)
            setMatches(result.ok ? { query, environmentId, hits: result.value.hits } : null);
        })
        .catch(() => {
          if (active) setMatches(null);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [registry, environmentId, query]);
  if (
    !query ||
    matches?.query !== query ||
    matches.environmentId !== environmentId ||
    !matches.hits.length
  )
    return null;
  const title = tr("지난 연구에서");
  return (
    <section aria-label={title} className="mt-4 space-y-1 text-left">
      <h3 className="text-meta font-medium text-muted-foreground">{title}</h3>
      <ul className="divide-y divide-border/60">
        {matches.hits.map((hit) => {
          const key = hit.kind + hit.id;
          const label = tr("원래 연구 보기");
          const [koCite, enCite] = onCite
            ? ["질문에 인용", "Cite"]
            : isCopied && copiedKey === key
              ? ["복사했어요", "Copied"]
              : ["인용 복사", "Copy citation"];
          const citeLabel = ko ? koCite : enCite;
          const [koKind, enKind] = kindLabels[hit.kind];
          return (
            <li key={key} className="py-2">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
                <div className="w-full min-w-0 flex-1">
                  <p className="flex min-w-0 items-center gap-1.5 text-meta text-muted-foreground">
                    <Badge variant="secondary">{ko ? koKind : enKind}</Badge>
                    <span className="truncate">{hit.projectTitle}</span>
                    <span aria-hidden>·</span>
                    <time className="shrink-0 tabular-nums" dateTime={hit.recordedAt}>
                      {hit.recordedAt.slice(0, 10)}
                    </time>
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-reading wrap-anywhere">{hit.text}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-live="polite"
                    onClick={() =>
                      onCite ? onCite(hit) : copyToClipboard(formatResearchCitation(hit), key)
                    }
                  >
                    {citeLabel}
                  </Button>
                  {hit.threadId && !hit.studyId ? (
                    <Link
                      className="text-detail underline-offset-4 hover:underline"
                      to="/$environmentId/$threadId"
                      params={{ environmentId, threadId: hit.threadId }}
                    >
                      {label}
                    </Link>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        if (!openStudy(hit)) setExpanded(expanded === key ? null : key);
                      }}
                    >
                      {label}
                    </Button>
                  )}
                </div>
              </div>
              {expanded === key && (
                <div className="mt-2 space-y-1 bg-muted/40 p-3 text-detail wrap-anywhere">
                  <p>
                    {hit.projectTitle} · {hit.recordedAt.slice(0, 10)}
                  </p>
                  <p>{hit.text}</p>
                  <p className="text-muted-foreground">
                    {[
                      hit.studyId,
                      hit.runId,
                      hit.reportId,
                      hit.version && "v" + hit.version,
                      hit.id,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
