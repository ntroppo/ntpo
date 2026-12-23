import { useRef, useState } from "react";
import type { Resume } from "../../../../../packages/research-workbench-core/src/model.ts";
import { message, type Run } from "./client";
import { tr } from "./translations";

export function useResumeSave(archived: boolean, run: Run, warn: (text: string) => void) {
  const [failed, fail] = useState("");
  const dirty = useRef<Resume | null>(null),
    pending = useRef<Promise<boolean> | null>(null),
    timer = useRef<number>(0);
  async function saveEdits(): Promise<boolean> {
    if (archived) {
      dirty.current = null;
      return true;
    }
    try {
      while (dirty.current) {
        const snapshot = dirty.current;
        await run("projects.saveResume", { ...snapshot });
        if (snapshot === dirty.current) dirty.current = null;
        fail("");
      }
      return true;
    } catch (error) {
      // Keep the cause next to Retry instead of covering the selected evidence with a second alert.
      warn("");
      fail(
        (error instanceof Error ? message(error.message) : null) ??
          tr("검토 저장소를 열 수 없어요."),
      );
      return false;
    }
  }
  function persist(): Promise<boolean> {
    window.clearTimeout(timer.current);
    pending.current ??= saveEdits().finally(() => {
      pending.current = null;
    });
    return pending.current;
  }
  function schedule(next: Resume) {
    if (archived) return;
    dirty.current = next;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void persist(), 650);
  }
  return { getDraft: () => dirty.current, schedule, persist, failed };
}
