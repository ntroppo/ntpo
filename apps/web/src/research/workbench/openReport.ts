import type { useNavigate } from "@tanstack/react-router";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { randomUUID } from "~/lib/utils";
import { invoke, message } from "./client";
import { tr } from "./translations";

export type Picked = { handle: string; names: string[] };
type Selection = { id: string; picked: Picked };

// The native picker replaces the previous handle only on success. Keep its
// opaque handle and file names out of the URL and browser history.
let pending: Selection | undefined;
let choosing = false;

export function takeReportSelection(id: string) {
  if (pending?.id !== id) return;
  const selection = pending;
  pending = undefined;
  return selection;
}

export async function openReport(navigate: ReturnType<typeof useNavigate>) {
  if (choosing) return;
  choosing = true;
  try {
    const id = "prj-" + randomUUID();
    const result = await invoke<Picked>(id, 0, "imports.choose");
    if (!result.ok) {
      if (result.code === "CANCELLED") return;
      throw Error(result.code);
    }
    pending = { id, picked: result.data };
    await navigate({ to: "/review", search: { intent: "import", target: id } });
  } catch (error) {
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: (error instanceof Error && message(error.message)) || tr("파일을 열지 못했어요."),
      }),
    );
  } finally {
    choosing = false;
  }
}
