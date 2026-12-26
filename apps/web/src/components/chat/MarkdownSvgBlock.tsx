import type { ScopedThreadRef } from "@ntpo/contracts";
import { CodeIcon, DownloadIcon, ImageIcon } from "~/components/solar";
import { use, useRef, useState, type ReactNode } from "react";

import { useResearchLocale } from "~/research/i18n";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { MarkdownCodeBlock } from "./MarkdownCodeBlock";
import { findRevealRef, MarkdownFindContext } from "./markdownFindContext";
import { parseAndSanitizeSvg } from "./markdownSvgModel";
import { PinVisualButton } from "./PinVisualButton";
import { downloadSafeSvg, renderSafeSvgNode } from "./safeSvgView";

export { downloadSafeSvg, renderSafeSvgNode };

export function MarkdownSvgBlock({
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

  const svgTree = !isStreaming ? parseAndSanitizeSvg(code) : null;
  const showDiagram = !showCode && !isStreaming && svgTree !== null;
  const toggleLabel = showCode
    ? ko
      ? "도식 보기"
      : "Show diagram"
    : ko
      ? "코드 보기"
      : "Show code";
  const exportLabel = ko ? "SVG 저장" : "Save SVG";

  return (
    <MarkdownCodeBlock
      code={code}
      language={language}
      fenceTitle={fenceTitle}
      theme={theme}
      isStreaming={isStreaming}
      canWrap={!showDiagram}
      diagram={showDiagram}
      viewToggle={
        svgTree === null || isStreaming ? null : (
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
              {showCode ? <ImageIcon className="size-3" /> : <CodeIcon className="size-3" />}
            </TooltipTrigger>
            <TooltipPopup side="top">{toggleLabel}</TooltipPopup>
          </Tooltip>
        )
      }
    >
      {showDiagram && svgTree !== null ? (
        <div data-inline-svg className="space-y-2 px-3.5 py-3 text-start">
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <Button
              type="button"
              variant="ghost-muted"
              size="xs"
              onClick={() => downloadSafeSvg(svgTree)}
              aria-label={exportLabel}
            >
              <DownloadIcon aria-hidden className="size-3" />
              <span>{exportLabel}</span>
            </Button>
            <PinVisualButton
              kind="svg"
              title={fenceTitle ?? (ko ? "도식" : "Diagram")}
              context={{ code, language, threadRef }}
            />
          </div>
          <div className="w-full overflow-x-auto">
            {renderSafeSvgNode(svgTree, "svg-root", true)}
          </div>
          {searching ? (
            <pre ref={sourceRevealRef} hidden aria-hidden>
              {code}
            </pre>
          ) : null}
        </div>
      ) : (
        children
      )}
    </MarkdownCodeBlock>
  );
}
