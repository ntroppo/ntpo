import {
  type ComputerUseReadiness,
  type ComputerUseRefusal,
  type ComputerUseRefusalReason,
} from "@ntpo/contracts";
import * as Schema from "effect/Schema";

import type { DriverWindowState } from "./computerUseObservation.ts";

export const WindowsWindowFacts = Schema.Struct({
  exists: Schema.Boolean,
  ownerPid: Schema.optionalKey(Schema.Number),
  ownerMatches: Schema.optionalKey(Schema.Boolean),
  sameSession: Schema.optionalKey(Schema.Boolean),

  epoch: Schema.optionalKey(Schema.String),
  elevatedTarget: Schema.optionalKey(Schema.Boolean),
  inputDesktop: Schema.optionalKey(Schema.String),

  focus: Schema.optionalKey(Schema.Literals(["secure", "clear", "unknown"])),
});
export type WindowsWindowFacts = typeof WindowsWindowFacts.Type;

const refuse = (reason: ComputerUseRefusalReason, message: string): ComputerUseRefusal => ({
  outcome: "refused",
  reason,
  message,
});

export function windowsDriverRead(
  read: DriverWindowState,
  states?: WindowsElementStates,
): DriverWindowState {
  if (read.elements === undefined) return read;
  const key = (role: string, label: string | undefined, frame: Frame) =>
    [role, label ?? "", frame.x, frame.y, frame.w, frame.h].join("|");
  const driverKeys = new Map<string, number>();
  for (const element of read.elements)
    if (element.frame) {
      const at = key(element.role, element.label, element.frame);
      driverKeys.set(at, (driverKeys.get(at) ?? 0) + 1);
    }
  const byKey = new Map<string, WindowsElementStates["elements"][number] | null>();
  for (const entry of states && !states.truncated ? states.elements : []) {
    const at = key(entry.role, entry.label, entry.frame);
    byKey.set(at, byKey.has(at) ? null : entry);
  }
  return {
    ...read,
    elements: read.elements.map(({ selected, ...element }) => {
      const at = element.frame ? key(element.role, element.label, element.frame) : undefined;
      const known = at !== undefined && driverKeys.get(at) === 1 ? byKey.get(at) : undefined;
      const checked =
        known?.toggle === "indeterminate"
          ? "mixed"
          : known?.toggle
            ? known.toggle === "on"
            : selected;
      const toggles = element.actions?.includes("toggle") || known?.toggle !== undefined;
      return {
        ...element,
        ...(toggles
          ? checked === undefined
            ? {}
            : { checked }
          : selected === undefined
            ? {}
            : { selected }),

        ...(known?.expand === undefined || known.expand === "leaf"
          ? {}
          : { expanded: known.expand !== "collapsed" }),
      };
    }),
  };
}

const Frame = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  w: Schema.Number,
  h: Schema.Number,
});
type Frame = typeof Frame.Type;

export const WindowsElementStates = Schema.Struct({
  elements: Schema.Array(
    Schema.Struct({
      frame: Frame,
      role: Schema.String,
      label: Schema.optionalKey(Schema.String),
      toggle: Schema.optionalKey(Schema.Literals(["on", "off", "indeterminate"])),
      expand: Schema.optionalKey(Schema.Literals(["collapsed", "expanded", "partial", "leaf"])),
    }),
  ),
  truncated: Schema.Boolean,
});
export type WindowsElementStates = typeof WindowsElementStates.Type;

export function windowsObservationTarget(
  facts: WindowsWindowFacts,
): { readonly epoch: string; readonly privateMode: boolean } | ComputerUseRefusal {
  if (!facts.exists) return refuse("windowNotFound", "That window is gone. List windows again.");
  if (facts.ownerMatches !== true)
    return refuse("ownerMismatch", "That window belongs to another process. List windows again.");
  if (facts.sameSession !== true)
    return refuse("targetRefused", "That window is in another Windows session.");
  if (facts.elevatedTarget !== false)
    return refuse(
      "targetRefused",
      "That window runs as administrator, and computer use never reaches elevated windows.",
    );
  if (facts.inputDesktop !== "Default")
    return refuse(
      "screenLocked",
      "The screen is locked or showing a Windows security prompt. Unlock it, then try again.",
    );
  if (!facts.epoch)
    return refuse("helperUnavailable", "NTPO Computer Use could not name that window.");
  return { epoch: facts.epoch, privateMode: facts.focus !== "clear" };
}

export const WindowsHelperReadiness = Schema.Struct({
  interactiveSession: Schema.Boolean,
  sessionId: Schema.NullOr(Schema.Number),
  consoleSessionId: Schema.Number,
  connectState: Schema.String,
  inputDesktop: Schema.String,
  uiAutomation: Schema.Boolean,
  helperElevated: Schema.Boolean,
});
export type WindowsHelperReadiness = typeof WindowsHelperReadiness.Type;

export function windowsComputerUseReadiness(input: {
  readonly facts: WindowsHelperReadiness;
  readonly helper: ComputerUseReadiness["helper"];
  readonly proof?: {
    readonly capture: "ready" | "blank" | "noWindow";
    readonly tree: "ready" | "empty";
  };
}): ComputerUseReadiness {
  const { facts } = input;
  const blockers: Array<ComputerUseReadiness["blockers"][number]> = [];
  const reasons: string[] = [];
  if (!facts.interactiveSession) {
    blockers.push("noInteractiveDesktop");
    reasons.push(
      "ntpo runs in Windows Session 0 (a service or SSH session), which has no desktop. Start ntpo from the signed-in desktop on this computer.",
    );
  } else if (facts.connectState === "disconnected") {
    if (facts.consoleSessionId !== facts.sessionId) blockers.push("otherUserAtConsole");
    reasons.push(
      "This Windows session is disconnected, so there is no screen to see. Reconnect to it, then try again.",
    );
  } else if (facts.inputDesktop !== "Default") {
    blockers.push("screenLocked");
    reasons.push(
      "The screen is locked or showing a Windows security prompt. Unlock it, then try again.",
    );
  }
  if (facts.helperElevated)
    reasons.push(
      "ntpo is running as administrator, and computer use never runs elevated. Start ntpo without Run as administrator.",
    );
  const usable = blockers.length === 0 && facts.interactiveSession && !facts.helperElevated;
  const visible = usable && facts.connectState === "active";
  if (usable && !facts.uiAutomation)
    reasons.push("UI Automation did not answer on this desktop. Try again.");
  if (usable && !visible)
    reasons.push("This Windows session is not showing a screen right now. Sign in to it.");

  const capture = !visible ? "unavailable" : (input.proof?.capture ?? "pending");
  const tree =
    !usable || !facts.uiAutomation ? "unavailable" : (input.proof?.tree ?? "unavailable");

  const captureReason = {
    ready: undefined,
    pending: "Computer use has not captured a window yet. Run the check.",
    blank: "The screenshot was blank. Keep the window visible.",
    noWindow: "There was no window to capture. Open one, then check again.",
    unavailable: "Screenshots are not possible until this desktop can be used.",
  }[capture];
  if (captureReason) reasons.push(captureReason);
  if (tree === "empty") reasons.push("The window's controls could not be read.");
  if (tree === "unavailable")
    reasons.push(
      usable && facts.uiAutomation
        ? "Computer use has not read a window's controls yet. Run the check."
        : "Window controls cannot be read until this desktop can be used.",
    );
  if (!usable) reasons.push("Agents cannot send input until this desktop can be used.");
  if (input.helper !== "authenticated")
    reasons.push(
      input.helper === "incompatible"
        ? "NTPO Computer Use is a different version than ntpo. Update ntpo."
        : "NTPO Computer Use could not prove it was started by ntpo.",
    );
  return {
    grants: {
      accessibility: usable && facts.uiAutomation ? "granted" : "unknown",
      screenCapture: visible ? "granted" : "unknown",
    },
    helper: input.helper,
    capture,
    tree,

    input: usable ? "background" : "unavailable",
    blockers,
    reasons,
  };
}
