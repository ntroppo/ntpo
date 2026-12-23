import { createContext, useContext } from "react";
import type { ProjectId } from "@ntpo/contracts";

export type DesignView = "chat" | "document" | "split";
export type DesignNavigation = {
  view: DesignView;
  canSplit: boolean;
  chat: () => void;
  refine: () => void;
  open: (projectId: ProjectId, saved: boolean, split?: boolean) => void;
};
export const DesignContext = createContext<DesignNavigation | null>(null);
export const useDesignNavigation = () => useContext(DesignContext);
