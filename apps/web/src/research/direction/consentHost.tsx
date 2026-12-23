import type { ProjectId, ResearchDirectionPreview } from "@ntpo/contracts";
import { useSyncExternalStore } from "react";

import type { ResearchClient } from "../client";
import { DirectionConsentDialog } from "./DirectionConsentDialog";
import type { DirectionConsentMode } from "./directionConsent";

interface PendingConsent {
  readonly preview: ResearchDirectionPreview;
  readonly mode: DirectionConsentMode;
  readonly resolve: (accepted: boolean) => void;
}

const MAX_REMEMBERED_PROJECTS = 64;
const PREVIEW_WAIT_MS = 10_000;
const listeners = new Set<() => void>();
const confirmedRevisions = new Map<string, number>();
let pending: PendingConsent | null = null;

function emit() {
  for (const listener of listeners) listener();
}

export function requestDirectionConsent(
  preview: ResearchDirectionPreview,
  mode: DirectionConsentMode,
): Promise<boolean> {
  pending?.resolve(false);
  return new Promise<boolean>((resolve) => {
    pending = { preview, mode, resolve };
    emit();
  });
}

export function answerDirectionConsent(accepted: boolean): void {
  const current = pending;
  pending = null;
  emit();
  current?.resolve(accepted);
}

function rememberConfirmedRevision(projectId: ProjectId, revision: number) {
  confirmedRevisions.delete(projectId);
  confirmedRevisions.set(projectId, revision);
  if (confirmedRevisions.size > MAX_REMEMBERED_PROJECTS) {
    const oldest = confirmedRevisions.keys().next().value;
    if (oldest !== undefined) confirmedRevisions.delete(oldest);
  }
}

export async function confirmDirectionProof(
  calls: Pick<ResearchClient, "directionContextPreview">,
  projectId: ProjectId,
): Promise<string | null | false> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const preview = await Promise.race([
    calls.directionContextPreview({ projectId }),
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), PREVIEW_WAIT_MS);
    }),
  ]).finally(() => clearTimeout(timer));
  if (preview === null || !preview.ok || !preview.value.enabled) return null;
  const confirmed = confirmedRevisions.get(projectId);
  if (confirmed !== undefined && confirmed === preview.value.compassRevision) {
    return preview.value.payload.sha256;
  }
  const mode: DirectionConsentMode =
    confirmed !== undefined && confirmed !== preview.value.compassRevision ? "stale" : "confirm";
  if (!(await requestDirectionConsent(preview.value, mode))) return false;
  rememberConfirmedRevision(projectId, preview.value.compassRevision);
  return preview.value.payload.sha256;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function currentDirectionConsent(): PendingConsent | null {
  return pending;
}

const snapshot = currentDirectionConsent;

export function DirectionConsentHost() {
  const current = useSyncExternalStore(subscribe, snapshot, snapshot);
  return (
    <DirectionConsentDialog
      preview={current?.preview ?? null}
      mode={current?.mode ?? "confirm"}
      onAnswer={answerDirectionConsent}
    />
  );
}
