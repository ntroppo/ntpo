import type { ModelSelection, ProviderInteractionMode, RuntimeMode } from "@ntpo/contracts";
import { tokenizeCliArgs } from "@ntpo/shared/cliArgs";
import { getModelSelectionStringOptionValue } from "@ntpo/shared/model";

import { compileClaudeModelSelection } from "../claudeModelOptions.ts";
import { getCodexServiceTierOptionValue } from "../codexModelOptions.ts";

interface TerminalChatArgsInput {
  readonly modelSelection: ModelSelection;
  readonly runtimeMode: RuntimeMode;
  readonly interactionMode: ProviderInteractionMode;
  readonly launchArgs: string;
  readonly prompt: string;
}

const CLAUDE_PERMISSION_MODE = {
  "approval-required": "default",
  "auto-accept-edits": "acceptEdits",
  auto: "auto",
  "full-access": "bypassPermissions",
} as const satisfies Record<RuntimeMode, string>;

export function claudeTerminalChatArgs(
  input: TerminalChatArgsInput & { readonly sessionId: string; readonly resume: boolean },
): string[] {
  const { apiModelId, effort, settings } = compileClaudeModelSelection(input.modelSelection);
  const launchArgs = tokenizeCliArgs(input.launchArgs);
  const ownSettings = launchArgs.some(
    (arg) => arg === "--settings" || arg.startsWith("--settings="),
  );
  return [
    ...launchArgs,
    "--model",
    apiModelId,
    ...(effort ? ["--effort", effort] : []),
    ...(ownSettings || Object.keys(settings).length === 0
      ? []
      : ["--settings", JSON.stringify(settings)]),
    "--permission-mode",
    input.interactionMode === "plan" ? "plan" : CLAUDE_PERMISSION_MODE[input.runtimeMode],
    ...(input.resume
      ? ["--resume", input.sessionId]
      : ["--session-id", input.sessionId, "--", input.prompt]),
  ];
}

// Codex's terminal app has no "untrusted" policy; read-only asks before anything that writes.
const CODEX_ACCESS = {
  "approval-required": ["--sandbox", "read-only", "--ask-for-approval", "on-request"],
  "auto-accept-edits": ["--sandbox", "workspace-write", "--ask-for-approval", "on-request"],
  auto: [
    "--sandbox",
    "workspace-write",
    "--ask-for-approval",
    "on-request",
    "-c",
    'approvals_reviewer="auto_review"',
  ],
  "full-access": ["--sandbox", "danger-full-access", "--ask-for-approval", "never"],
} as const satisfies Record<RuntimeMode, ReadonlyArray<string>>;

export function codexTerminalChatArgs(
  input: TerminalChatArgsInput & { readonly resumeThreadId: string | null },
): string[] {
  const effort = getModelSelectionStringOptionValue(input.modelSelection, "reasoningEffort");
  const serviceTier = getCodexServiceTierOptionValue(input.modelSelection);
  const options = [
    ...tokenizeCliArgs(input.launchArgs),
    "--model",
    input.modelSelection.model,
    ...(effort ? ["-c", `model_reasoning_effort=${JSON.stringify(effort)}`] : []),
    ...(serviceTier ? ["-c", `service_tier=${JSON.stringify(serviceTier)}`] : []),
    ...CODEX_ACCESS[input.runtimeMode],
  ];
  return input.resumeThreadId === null
    ? [...options, "--", input.prompt]
    : ["resume", ...options, input.resumeThreadId];
}

const collapsed = (text: string) => text.replace(/\s+/gu, " ").trim();

/** The Codex session this chat started: the first one after it with the same opening message. */
export function findCodexTerminalChat(
  sessions: ReadonlyArray<{
    readonly id: string;
    readonly createdAt: number;
    readonly preview: string;
  }>,
  chat: { readonly createdAtSeconds: number; readonly prompt: string },
): string | null {
  const prompt = collapsed(chat.prompt);
  const matches = sessions.filter((session) => {
    const preview = collapsed(session.preview);
    return (
      session.createdAt >= Math.floor(chat.createdAtSeconds) &&
      preview.length > 0 &&
      (preview === prompt || (preview.length >= 40 && prompt.startsWith(preview)))
    );
  });
  return matches.toSorted((left, right) => left.createdAt - right.createdAt)[0]?.id ?? null;
}
