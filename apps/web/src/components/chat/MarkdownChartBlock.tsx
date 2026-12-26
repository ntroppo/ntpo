import type { ScopedThreadRef } from "@ntpo/contracts";
import { ChartNoAxesColumnIcon, CodeIcon } from "~/components/solar";
import { use, useRef, useState, type ReactNode } from "react";

import { useResearchLocale } from "~/research/i18n";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { InlineChartView } from "./InlineChartView";
import { MarkdownCodeBlock } from "./MarkdownCodeBlock";
import { parseChartSpec } from "./markdownChartModel";
import { findRevealRef, MarkdownFindContext } from "./markdownFindContext";

export { InlineChartView };

export function MarkdownChartBlock({
  code,
  language,
  fenceTitle,
  theme,
  isStreaming,
  threadRef,
  children,
}: {
  readonly code: string;
  readonly language: string;
  readonly fenceTitle: string | null;
  readonly theme: "light" | "dark";
  readonly isStreaming: boolean;
  readonly threadRef?: ScopedThreadRef | undefined;
  readonly children: ReactNode;
}) {
  const ko = useResearchLocale() === "ko";
  const [showCode, setShowCode] = useState(false);
  const refocusToggle = useRef(false);
  const focusReplacementToggle = (button: HTMLButtonElement | null) => {
    if (!button || !refocusToggle.current) return;
    refocusToggle.current = false;
    button.focus();
  };
  const searching = use(MarkdownFindContext);
  const revealSource = () => setShowCode(true);
  const sourceRevealRef = findRevealRef(revealSource);

  const spec = !isStreaming ? parseChartSpec(code, language) : null;
  const showChart = !showCode && !isStreaming && spec !== null;
  const toggleLabel = showCode ? (ko ? "차트 보기" : "Show chart") : ko ? "코드 보기" : "Show code";

  return (
    <MarkdownCodeBlock
      code={code}
      language={language}
      fenceTitle={fenceTitle}
      theme={theme}
      isStreaming={isStreaming}
      canWrap={!showChart}
      diagram={showChart}
      viewToggle={
        spec === null || isStreaming ? null : (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  ref={focusReplacementToggle}
                  type="button"
                  variant="ghost-muted"
                  size="icon-xs"
                  onClick={() => {
                    refocusToggle.current = true;
                    setShowCode((value) => !value);
                  }}
                  aria-label={toggleLabel}
                />
              }
            >
              {showCode ? (
                <ChartNoAxesColumnIcon className="size-3" />
              ) : (
                <CodeIcon className="size-3" />
              )}
            </TooltipTrigger>
            <TooltipPopup side="top">{toggleLabel}</TooltipPopup>
          </Tooltip>
        )
      }
    >
      {showChart && spec !== null ? (
        <>
          <InlineChartView spec={spec} pinContext={{ code, language, threadRef }} />
          {searching ? (
            <pre ref={sourceRevealRef} hidden aria-hidden>
              {code}
            </pre>
          ) : null}
        </>
      ) : (
        children
      )}
    </MarkdownCodeBlock>
  );
}
