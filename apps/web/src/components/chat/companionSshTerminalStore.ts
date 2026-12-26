import { create } from "zustand";

interface CompanionSshTerminalStoreState {
  /** Holds open threads only. Not persisted, so a restart never reconnects by itself. */
  openThreadKeys: ReadonlySet<string>;
  isOpen: (threadKey: string) => boolean;
  setOpen: (threadKey: string, open: boolean) => void;
  toggle: (threadKey: string) => void;
}

export const useCompanionSshTerminalStore = create<CompanionSshTerminalStoreState>()(
  (set, get) => ({
    openThreadKeys: new Set(),
    isOpen: (threadKey) => get().openThreadKeys.has(threadKey),
    setOpen: (threadKey, open) => {
      if (get().isOpen(threadKey) === open) return;
      const openThreadKeys = new Set(get().openThreadKeys);
      if (open) openThreadKeys.add(threadKey);
      else openThreadKeys.delete(threadKey);
      set({ openThreadKeys });
    },
    toggle: (threadKey) => get().setOpen(threadKey, !get().isOpen(threadKey)),
  }),
);
