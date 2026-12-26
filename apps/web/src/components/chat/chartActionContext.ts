import { createContext } from "react";

/** Takes a chart's follow-up prompt where the visible composer belongs to another conversation. */
export const ChartActionContext = createContext<((prompt: string) => void) | null>(null);
