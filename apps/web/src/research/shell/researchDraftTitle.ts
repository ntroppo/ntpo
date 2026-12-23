import type { ScopedThreadRef } from "@ntpo/contracts";
import { scopedThreadKey } from "@ntpo/client-runtime/environment";
import { useRightPanelStore } from "~/rightPanelStore";
import { useResearchLocale } from "../i18n";

/** The empty-chat headline while the research board is open beside it, or null. */
export function useResearchDraftTitle(threadRef: ScopedThreadRef | null | undefined) {
  const ko = useResearchLocale() === "ko";
  const research = useRightPanelStore((state) => {
    const panel = threadRef ? state.byThreadKey[scopedThreadKey(threadRef)] : undefined;
    return !!panel?.isOpen && panel.activeSurfaceId === "research";
  });
  if (!research) return null;
  return ko ? "무엇이 궁금하세요?" : "What would you like to find out?";
}
