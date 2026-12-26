import { CodeIcon, DownloadIcon, ImageIcon } from "~/components/solar";
import { createElement, use, useRef, useState, type ReactNode } from "react";

import { useResearchLocale } from "~/research/i18n";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { MarkdownCodeBlock } from "./MarkdownCodeBlock";
import { findRevealRef, MarkdownFindContext } from "./markdownFindContext";
import {
  mapSvgAttrToReactProp,
  parseAndSanitizeSvg,
  serializeSafeSvg,
  type SafeSvgElementNode,
  type SafeSvgNode,
} from "./markdownSvgModel";

function downloadSafeSvg(root: SafeSvgElementNode) {
  const markup = serializeSafeSvg(root);
  const blob = new Blob([markup], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "ntpo-diagram.svg";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderSafeSvgNode(
  node: SafeSvgNode,
  key: string,
  isRoot = false,
): ReactNode {
  if (node.kind === "text") {
    return node.value;
  }
  const props: Record<string, unknown> = { key };
  for (const [attr, value] of Object.entries(node.attrs)) {
    props[mapSvgAttrToReactProp(attr)] = value;
  }
  if (isRoot) {
    props.className = "h-auto max-h-96 w-full text-foreground";
  }
  const children = node.children.map((child, childIdx) =>
    renderSafeSvgNode(child, `${key}.${child.kind === "element" ? child.tag : "t"}.${childIdx}`),
  );
  return createElement(node.tag, props, ...children);
}

export function MarkdownSvgBlock({
  code,
  language,
  fenceTitle,
  theme,
  isStreaming,
  children,
}: {
  readonly code: string;
  readonly language: string;
  readonly fenceTitle: string | null;
  readonly theme: "light" | "dark";
  readonly isStreaming: boolean;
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
          <div className="flex items-center justify-end">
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
          </div>
          <div className="w-full overflow-x-auto">{renderSafeSvgNode(svgTree, "svg-root", true)}</div>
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
