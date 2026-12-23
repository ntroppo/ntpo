import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@ntpo/contracts";
import { ntpoBotAlertMode } from "@ntpo/contracts/channel-bot-attention";
import { Atom } from "effect/reactivity";
import { useSyncExternalStore } from "react";
import { channelEnvironment } from "~/state/channels";
import { environmentPresentations, environmentSummaries } from "~/state/presentation";
import { serverEnvironment } from "~/state/server";
import { canNotify, createBotNotification } from "./botNotification";

type StudyAlertKind = "failure" | "approval" | "result" | "review";
type DeviceChoice = "on" | "off" | "previous";

const key = "ntpo:bot-study-alerts:v1";
const runKey = "ntpo:study-notifications:v1";
const previousKeys: Record<StudyAlertKind, string> = {
  failure: runKey,
  result: runKey,
  approval: "ntpo:study-approval-notifications:v1",
  review: "ntpo:study-review-notifications:v1",
};
const allKinds = Object.keys(previousKeys).join(" ");

function readPrevious() {
  try {
    return Object.entries(previousKeys)
      .filter(([, storageKey]) => localStorage.getItem(storageKey) === "on")
      .map(([kind]) => kind)
      .join(" ");
  } catch {
    return "";
  }
}

function readChoice(): DeviceChoice {
  try {
    const choice = localStorage.getItem(key);
    return choice === "on" || choice === "off" ? choice : "previous";
  } catch {
    return "off";
  }
}

function subscribe(refresh: () => void) {
  window.addEventListener("storage", refresh);
  window.addEventListener("focus", refresh);
  window.addEventListener(key, refresh);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener("focus", refresh);
    window.removeEventListener(key, refresh);
  };
}

export function refreshStudyAlertPermission() {
  window.dispatchEvent(new Event(key));
}

export function setStudyAlertDeviceChoice(choice: DeviceChoice) {
  try {
    if (choice === "previous") localStorage.removeItem(key);
    else localStorage.setItem(key, choice);
    refreshStudyAlertPermission();
    return true;
  } catch {
    return false;
  }
}

export function useStudyAlertDeviceChoice() {
  const saved = useSyncExternalStore(subscribe, readChoice);
  const previous = useSyncExternalStore(subscribe, readPrevious);
  const mixed = previous !== "" && previous !== allKinds;
  const choice = saved === "previous" && !mixed ? (previous ? "on" : "off") : saved;
  return { choice, mixed, previous };
}

const computerPolicy = Atom.family((environmentId: EnvironmentId) =>
  Atom.make((get) => {
    const computer = get(environmentPresentations.presentationAtom(environmentId));
    if (
      computer?.connection?.phase !== "connected" ||
      computer.serverConfig?.environment.capabilities.ntpoBotAttention !== true ||
      !get(channelEnvironment.listBotAttention.permissionAtom(environmentId))
    )
      return "off";
    const settings = get(serverEnvironment.settingsValueAtom(environmentId));
    return settings ? ntpoBotAlertMode(settings.ntpoBotAlerts, settings.ntpoBotResultsOnly) : "off";
  }),
);

const policy = Atom.family((allowed: string) =>
  Atom.make((get) => {
    const modes = new Map(
      get(environmentSummaries.environmentIdsAtom).map((id) => [id, get(computerPolicy(id))]),
    );
    return (environmentId: EnvironmentId, kind: StudyAlertKind) => {
      const mode = modes.get(environmentId);
      if (!allowed.includes(kind) || !canNotify()) return false;
      // Unlike a bot task, a failed experiment has always required user action.
      const needsYou = kind === "approval" || kind === "failure";
      return mode === "needs_you_and_results" || mode === (needsYou ? "needs_you" : "results");
    };
  }),
);

export function useBotStudyAlerts() {
  const { choice, previous } = useStudyAlertDeviceChoice();
  const permitted = useSyncExternalStore(subscribe, canNotify);
  const allowed = !permitted || choice === "off" ? "" : choice === "on" ? allKinds : previous;
  return useAtomValue(policy(allowed));
}

export function showBotStudyAlert(body: string, onClick: () => void, silent: boolean): void {
  const notification = createBotNotification("NTPO", { body, tag: "ntpo-studies", silent });
  notification?.addEventListener(
    "click",
    () => {
      notification.close();
      window.focus();
      void window.desktopBridge?.revealWindow?.().catch(() => undefined);
      onClick();
    },
    { once: true },
  );
}
