import { useMediaQuery } from "./hooks/useMediaQuery";

export const RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY = "(max-width: 980px)";

export type ThreadPanelPresentation = "inline" | "popover";

// Review can use the narrower split. Keep the sheet breakpoint for tools such as file diffs.
export function rightPanelSheetQuery(research: boolean) {
  return research ? "(max-width: 839px)" : RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY;
}

export function useRightPanelSheet(research: boolean, maximized: boolean) {
  const narrow = useMediaQuery(rightPanelSheetQuery(research));
  return narrow && !maximized;
}
