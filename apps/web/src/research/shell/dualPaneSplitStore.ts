import { scopedThreadKey } from "@ntpo/client-runtime/environment";
import type { ScopedThreadRef } from "@ntpo/contracts";
import { create } from "zustand";

interface DualPaneSplitState {
  /** Not persisted, so opening the app never follows a second conversation by itself. */
  enabled: boolean;
  secondaryThread: ScopedThreadRef | null;
  openSplit: (ref: ScopedThreadRef) => void;
  setSecondaryThread: (ref: ScopedThreadRef) => void;
  closeSplit: () => void;
  /** Turns the split off, or on beside the first candidate the main pane is not showing. */
  toggleSplit: (
    candidates: ReadonlyArray<ScopedThreadRef>,
    activeThreadKey?: string | null,
  ) => void;
}

const sameThread = (left: ScopedThreadRef | null, right: ScopedThreadRef) =>
  left !== null && scopedThreadKey(left) === scopedThreadKey(right);

export const useDualPaneSplitStore = create<DualPaneSplitState>()((set, get) => ({
  enabled: false,
  secondaryThread: null,
  openSplit: (ref) => {
    if (get().enabled && sameThread(get().secondaryThread, ref)) return;
    set({ enabled: true, secondaryThread: ref });
  },
  setSecondaryThread: (ref) => {
    if (sameThread(get().secondaryThread, ref)) return;
    set({ secondaryThread: ref });
  },
  closeSplit: () => {
    if (!get().enabled && get().secondaryThread === null) return;
    set({ enabled: false, secondaryThread: null });
  },
  toggleSplit: (candidates, activeThreadKey = null) => {
    if (get().enabled) {
      get().closeSplit();
      return;
    }
    const next = candidates.find((ref) => scopedThreadKey(ref) !== activeThreadKey);
    if (next) get().openSplit(next);
  },
}));
