import { observeResize } from "~/lib/observeResize";
import { createContext, useLayoutEffect, useRef, useState } from "react";

export const ReadingScope = createContext<string | null>(null);
const prefix = "ntpo:reading:v1:";

export function readPosition(key: string): string | null {
  try {
    return window.localStorage.getItem(prefix + key);
  } catch {
    return null;
  }
}

export function writePosition(key: string, value: string | null): boolean {
  try {
    if (value === null) window.localStorage.removeItem(prefix + key);
    else window.localStorage.setItem(prefix + key, value);
    return true;
  } catch {
    return false;
  }
}

export function useReadingChoice<T>(key: string | null, parse: (raw: string | null) => T) {
  const [choice, set] = useState(() => ({ key, value: parse(key ? readPosition(key) : null) }));
  if (choice.key !== key) set({ key, value: parse(key ? readPosition(key) : null) });
  return [
    choice.value,
    (value: T) => {
      set({ key, value });
      if (key) writePosition(key, value === null ? null : String(value));
    },
  ] as const;
}

// Reports and evidence grow as the server replies. Stop restoring as soon as the reader interacts.
export function useReadingScroll(key: string) {
  const element = useRef<HTMLDivElement>(null);
  // oxlint-disable-next-line ntpo/react-effect-budget -- Restore the actual scroller as delayed content grows and flush its position before unmount.
  useLayoutEffect(() => {
    const node = element.current;
    if (!node) return;
    const storageKey = "scroll:" + key;
    const offset = Number(readPosition(storageKey));
    let restoring = Number.isFinite(offset) && offset > 0;
    let timer: number | undefined;
    let disconnect: (() => void) | undefined;
    const stop = () => {
      restoring = false;
      disconnect?.();
    };
    const restore = () => {
      if (!restoring) return;
      node.scrollTop = offset;
      if (node.scrollTop >= offset - 1) stop();
    };
    const save = () => {
      if (!restoring && node.clientHeight > 0) writePosition(storageKey, String(node.scrollTop));
    };
    const scroll = () => {
      if (restoring) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(save, 120);
    };
    const inputs = ["pointerdown", "keydown", "wheel", "touchstart"];
    if (restoring) {
      disconnect = observeResize(Array.from(node.children), restore);
      for (const event of inputs) node.addEventListener(event, stop, { passive: true });
      restore();
    } else node.scrollTop = 0;
    node.addEventListener("scroll", scroll);
    window.addEventListener("pagehide", save);
    return () => {
      if (timer !== undefined) save();
      window.clearTimeout(timer);
      disconnect?.();
      node.removeEventListener("scroll", scroll);
      for (const event of inputs) node.removeEventListener(event, stop);
      window.removeEventListener("pagehide", save);
    };
  }, [key]);
  return element;
}
