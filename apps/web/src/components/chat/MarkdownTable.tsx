import { ChartNoAxesColumnIcon, CheckIcon, CopyIcon, TableIcon } from "~/components/solar";
import { use, useEffect, useRef, useState, type ComponentProps } from "react";

import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import {
  serializeTableElementToCsv,
  serializeTableElementToHtml,
  serializeTableElementToMarkdown,
} from "../../markdown-clipboard";
import { useResearchLocale } from "~/research/i18n";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { ScrollArea } from "../ui/scroll-area";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { InlineChartView } from "./MarkdownChartBlock";
import { reportMarkdownActionFailure, type TableCopyFormat } from "./markdownActionFailure";
import { extractChartFromTable, type InlineChartSpec } from "./markdownChartModel";
import { MarkdownTableCopyOnCard } from "./markdownTableCopyOnCard";

type TableTextFormat = Exclude<TableCopyFormat, "png">;

const TABLE_COPY_SERIALIZERS: Record<TableTextFormat, (table: Element) => string> = {
  markdown: serializeTableElementToMarkdown,
  csv: serializeTableElementToCsv,
  html: serializeTableElementToHtml,
};

// Loaded on first use; the clipboard write still starts inside the click.
const renderTablePng = (table: HTMLTableElement) =>
  import("./tablePng").then((module) => module.renderTablePng(table));

export function MarkdownTable({ children, ...props }: ComponentProps<"table">) {
  const ko = useResearchLocale() === "ko";
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onCard = use(MarkdownTableCopyOnCard);
  const [chartSpec, setChartSpec] = useState<InlineChartSpec | null>(null);
  const [showChart, setShowChart] = useState(false);

  const {
    copyToClipboard,
    copyPngToClipboard,
    isCopied: copied,
  } = useCopyToClipboard<TableCopyFormat>({
    timeout: 1200,
    onError: (cause, format) =>
      reportMarkdownActionFailure({ operation: "copy-table", format }, cause),
  });
  const copyLabel = copied ? "Copied" : "Copy table";
  // Insecure origins (plain http over a LAN or tailnet) have no async clipboard for images.
  const canCopyPng =
    typeof ClipboardItem !== "undefined" && typeof navigator.clipboard?.write === "function";

  useEffect(() => {
    const table = containerRef.current?.querySelector("table");
    if (!table) {
      setChartSpec(null);
      setShowChart(false);
      return;
    }
    const sync = () => {
      const nextSpec = extractChartFromTable(table);
      setChartSpec(nextSpec);
      if (!nextSpec) setShowChart(false);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(table, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, []);

  const handleCopy = (format: TableTextFormat) => {
    const table = containerRef.current?.querySelector("table");
    if (!table) return;
    const text = TABLE_COPY_SERIALIZERS[format](table);
    // Plain-text targets get the markup; rich targets (mail, docs, wikis) paste a real table.
    copyToClipboard(
      text,
      format,
      format === "html" ? { "text/html": `<meta charset="utf-8">${text}` } : undefined,
      { requireHtml: format === "html" },
    );
  };

  const handleCopyPng = () => {
    const table = containerRef.current?.querySelector("table");
    if (!table) return;
    copyPngToClipboard(() => renderTablePng(table), "png");
  };

  const toggleChartLabel = showChart ? (ko ? "표" : "Table") : ko ? "차트" : "Chart";

  return (
    <div ref={containerRef} className="chat-markdown-table-container">
      <div className={showChart && chartSpec ? "hidden" : undefined}>
        <ScrollArea radius="none" chainVerticalScroll scrollFade className="w-full max-w-full">
          <table {...props}>{children}</table>
        </ScrollArea>
      </div>
      {showChart && chartSpec ? (
        <div className="my-2 overflow-hidden rounded-lg border border-border/70 bg-secondary/40">
          <InlineChartView spec={chartSpec} />
        </div>
      ) : null}
      {/* Stays within the row's px-1: the chat lane clips sideways overflow. */}
      <div
        className={
          onCard && !showChart
            ? "ntpo-table-card-copy absolute end-2 top-2.5 flex items-center gap-1 select-none"
            : "mt-0.5 -mx-1 flex items-center justify-end gap-1 select-none"
        }
      >
        {chartSpec ? (
          <Button
            type="button"
            variant="ghost-muted"
            size="xs"
            onClick={() => setShowChart((prev) => !prev)}
            aria-pressed={showChart}
            aria-label={
              showChart ? (ko ? "표 보기" : "Show table") : ko ? "차트로 보기" : "View as chart"
            }
          >
            {showChart ? (
              <TableIcon aria-hidden className="size-3" />
            ) : (
              <ChartNoAxesColumnIcon aria-hidden className="size-3" />
            )}
            <span>{toggleChartLabel}</span>
          </Button>
        ) : null}
        <Menu>
          <Tooltip>
            <TooltipTrigger
              render={
                <MenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost-muted"
                      size="icon-xs"
                      aria-label={copyLabel}
                    />
                  }
                />
              }
            >
              {copied ? <CheckIcon className="size-3" /> : <CopyIcon className="size-3" />}
            </TooltipTrigger>
            <TooltipPopup side="top">{copyLabel}</TooltipPopup>
          </Tooltip>
          <MenuPopup align="end">
            <MenuItem onClick={() => handleCopy("markdown")}>Copy as Markdown</MenuItem>
            <MenuItem onClick={() => handleCopy("csv")}>Copy as CSV</MenuItem>
            <MenuItem onClick={() => handleCopy("html")}>Copy as HTML</MenuItem>
            {canCopyPng ? <MenuItem onClick={handleCopyPng}>Copy as PNG</MenuItem> : null}
          </MenuPopup>
        </Menu>
      </div>
    </div>
  );
}
