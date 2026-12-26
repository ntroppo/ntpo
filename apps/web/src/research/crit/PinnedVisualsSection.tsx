// Import the views, not the Markdown*Block modules: those load the code highlighter into reports.
import { downloadChartSvg, InlineChartView } from "~/components/chat/InlineChartView";
import { parseChartSpec } from "~/components/chat/markdownChartModel";
import { parseAndSanitizeSvg } from "~/components/chat/markdownSvgModel";
import { downloadSafeSvg, renderSafeSvgNode } from "~/components/chat/safeSvgView";
import { DownloadIcon, PinOffIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { useResearchLocale } from "../i18n";
import { type PinnedVisualItem, usePinnedVisualsStore } from "../study/pinnedVisualsStore";

function renderVisual(item: PinnedVisualItem) {
  if (item.kind === "svg") {
    const root = parseAndSanitizeSvg(item.code);
    return root
      ? {
          content: (
            <div className="w-full overflow-x-auto">
              {renderSafeSvgNode(root, "svg-root", true)}
            </div>
          ),
          save: () => downloadSafeSvg(root),
        }
      : null;
  }
  const spec = parseChartSpec(item.code, item.language);
  return spec
    ? {
        // The row shows the title, and follow-up actions belong to the chat that offered them.
        content: (
          <div className="@container/chat-lane">
            <InlineChartView
              spec={{ ...spec, title: undefined, actions: undefined }}
              showExport={false}
              className="px-0 py-0"
            />
          </div>
        ),
        save: () => downloadChartSvg(spec),
      }
    : null;
}

function PinnedVisual({ item, ko }: { readonly item: PinnedVisualItem; readonly ko: boolean }) {
  const unpinVisual = usePinnedVisualsStore((state) => state.unpinVisual);
  const visual = renderVisual(item);
  const saveLabel = ko ? "SVG 저장" : "Save SVG";
  const unpinLabel = ko ? "고정 해제" : "Unpin";
  const pinnedAt = new Date(item.pinnedAt);
  const validTime = Number.isFinite(pinnedAt.getTime());

  return (
    <li className="space-y-3 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h5 className="text-base font-medium">{item.title}</h5>
          {validTime ? (
            <time dateTime={pinnedAt.toISOString()} className="text-meta text-muted-foreground">
              {new Intl.DateTimeFormat(ko ? "ko-KR" : "en-US", {
                dateStyle: "medium",
                timeStyle: "short",
              }).format(pinnedAt)}
            </time>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {visual ? (
            <Button
              type="button"
              variant="ghost-muted"
              size="xs"
              onClick={visual.save}
              aria-label={`${saveLabel}: ${item.title}`}
            >
              <DownloadIcon aria-hidden className="size-3" />
              <span>{saveLabel}</span>
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost-muted"
            size="xs"
            onClick={() => unpinVisual(item.id)}
            aria-label={`${unpinLabel}: ${item.title}`}
          >
            <PinOffIcon aria-hidden className="size-3" />
            <span>{unpinLabel}</span>
          </Button>
        </div>
      </div>
      {visual ? (
        visual.content
      ) : (
        <p role="note" className="text-sm text-muted-foreground">
          {ko ? "이 시각화를 표시할 수 없어요." : "This visual can't be displayed."}
        </p>
      )}
    </li>
  );
}

/** Visuals pinned from chats in this project, plus pins that recorded no project. */
export function PinnedVisualsSection({ projectKey }: { readonly projectKey?: string | undefined }) {
  const ko = useResearchLocale() === "ko";
  const items = usePinnedVisualsStore((state) => state.items).filter(
    (item) =>
      projectKey === undefined || item.projectKey === undefined || item.projectKey === projectKey,
  );
  if (items.length === 0) return null;
  const heading = ko ? "대화에서 고정한 시각화" : "Pinned from chat";
  return (
    <section aria-label={heading} className="border-t border-border/60 pt-4">
      <h4 className="text-section font-semibold">{heading}</h4>
      <ul className="divide-y divide-border/60">
        {items.map((item) => (
          <PinnedVisual key={item.id} item={item} ko={ko} />
        ))}
      </ul>
    </section>
  );
}
