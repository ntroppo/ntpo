import { useState } from "react";

import { type ResizableWidthHandlers, useResizableWidth } from "./useResizableWidth";
import { observeResize } from "../lib/observeResize";

export interface PreviewPanelInlineSize {
  readonly width: number;
  readonly handlers: ResizableWidthHandlers;
  /** Ref-callback body for the panel host: measures the row the panel shares. */
  readonly observeRow: (host: HTMLElement) => () => void;
}

const PREVIEW_PANEL_WIDTH_STORAGE_KEY = "ntpo:preview-panel-width";
const PREVIEW_PANEL_MIN_WIDTH = 360;
const PREVIEW_PANEL_MAX_WIDTH_FRACTION = 0.7;
/** Below this, the sibling chat column's composer overflows. */
const SIBLING_COLUMN_MIN_WIDTH = 360;
const PREVIEW_PANEL_DEFAULT_WIDTH = 540;
const REVIEW_MIN_WIDTH = 260;
const REVIEW_DEFAULT_FRACTION = 0.38;
const REVIEW_DEFAULT_CAP = 440;

export function usePreviewPanelInlineSize(
  options: {
    readonly review?: boolean | undefined;
    readonly enabled?: boolean | undefined;
    readonly widthStorageKey?: string | undefined;
    readonly defaultWidth?: number | undefined;
    readonly container?: HTMLElement | null | undefined;
  } = {},
): PreviewPanelInlineSize {
  const enabled = options.enabled ?? true;
  const container = options.container;
  const [rowWidth, setRowWidth] = useState<number | undefined>(undefined);
  const [viewport, setViewport] = useState(() =>
    typeof window === "undefined" ? 1280 : window.innerWidth,
  );
  const review = options.review === true;
  const minWidth = review ? REVIEW_MIN_WIDTH : PREVIEW_PANEL_MIN_WIDTH;
  const maxWidth = getPreviewPanelMaxWidth(viewport, minWidth, rowWidth);
  const key = options.widthStorageKey ?? PREVIEW_PANEL_WIDTH_STORAGE_KEY;
  // Reserve room for reading beside review. A wider file viewer keeps its own size.
  const { width, handlers } = useResizableWidth({
    storageKey: review ? key + ":research" : key,
    defaultWidth: review
      ? Math.min(REVIEW_DEFAULT_CAP, Math.round((rowWidth ?? viewport) * REVIEW_DEFAULT_FRACTION))
      : (options.defaultWidth ?? PREVIEW_PANEL_DEFAULT_WIDTH),
    minWidth,
    maxWidth,
    edge: "left",
  });
  const observeRow = (host: HTMLElement) => {
    const row = container ?? (enabled ? host.parentElement : null) ?? null;
    // Ref callbacks run before paint, so the width is clamped without an over-wide
    // flash on mount. Ignore changes beyond the point where neither size can grow.
    const measure = () => {
      const viewportWidth = window.innerWidth;
      const largestUsefulRow = Math.max(
        Math.floor(viewportWidth * PREVIEW_PANEL_MAX_WIDTH_FRACTION) + SIBLING_COLUMN_MIN_WIDTH,
        review ? Math.ceil(REVIEW_DEFAULT_CAP / REVIEW_DEFAULT_FRACTION) : 0,
      );
      setViewport(viewportWidth);
      setRowWidth(row ? Math.min(row.clientWidth, largestUsefulRow) : undefined);
    };
    measure();
    let frame = 0;
    const onResize = () => {
      if (frame !== 0) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };
    window.addEventListener("resize", onResize);
    const stopObserving = row ? observeResize(row, measure) : undefined;
    return () => {
      window.removeEventListener("resize", onResize);
      if (frame !== 0) window.cancelAnimationFrame(frame);
      stopObserving?.();
    };
  };
  return { width, handlers, observeRow };
}

function getPreviewPanelMaxWidth(
  viewportWidth: number,
  minWidth: number,
  containerWidth?: number,
): number {
  const fractionCap = Math.floor(viewportWidth * PREVIEW_PANEL_MAX_WIDTH_FRACTION);
  const containerCap =
    containerWidth === undefined ? Infinity : Math.floor(containerWidth) - SIBLING_COLUMN_MIN_WIDTH;
  // Keep max >= min; an inverted clamp would overwrite the saved width on drag end.
  return Math.max(minWidth, Math.min(fractionCap, containerCap));
}
