import {
  type ResearchApprovalChoice,
  researchApprovalChoiceForKey,
  type ResearchGateCheck,
} from "@ntpo/contracts";

import type { ResearchMessages } from "../i18n";

export type GateVerdictKind = "unchecked" | "unverified" | "aligned" | "conflict";

export const OVERRIDE_REASON_MAX = 2000;

export function gateVerdictKind(check: ResearchGateCheck | null): GateVerdictKind {
  if (check === null) return "unchecked";
  return check.verdict;
}

export function gateVerdictLabel(text: ResearchMessages, kind: GateVerdictKind): string {
  switch (kind) {
    case "unchecked":
    case "unverified":
      return text.verdictUnchecked;
    case "aligned":
      return text.verdictAligned;
    case "conflict":
      return text.verdictConflict;
  }
}

export function gateVerdictHint(text: ResearchMessages, kind: GateVerdictKind): string {
  return {
    unchecked: text.verdictUncheckedHint,
    unverified: text.verdictUnverifiedHint,
    aligned: text.verdictAlignedHint,
    conflict: text.verdictConflictHint,
  }[kind];
}

export function allowBlocked(check: ResearchGateCheck | null): boolean {
  return check !== null && check.verdict === "conflict" && check.state !== "overridden";
}

export type OverrideStep = "none" | "request" | "reason" | "done";

export function overrideStep(check: ResearchGateCheck | null): OverrideStep {
  if (check === null || check.verdict !== "conflict") return "none";
  if (check.state === "overridden") return "done";
  if (check.state === "awaiting_second_confirmation" && check.confirmationId !== null)
    return "reason";
  return "request";
}

export type ReasonCheck =
  | { readonly ok: true; readonly reason: string }
  | { readonly ok: false; readonly problem: "empty" | "too_long" };

export function validateOverrideReason(raw: string): ReasonCheck {
  const reason = raw.trim();
  if (reason === "") return { ok: false, problem: "empty" };
  if (reason.length > OVERRIDE_REASON_MAX) return { ok: false, problem: "too_long" };
  return { ok: true, reason };
}

export function approvalChoiceForKey(key: string): ResearchApprovalChoice | null {
  if (!/^[0-9]$/u.test(key)) return null;
  return researchApprovalChoiceForKey(Number(key));
}
