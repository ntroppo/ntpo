import type { ModelSelection } from "@ntpo/contracts";

/** The brand a conversation runs on, as far as its instance and model names tell. */
export function inferThreadDriver(
  selection: Partial<Pick<ModelSelection, "instanceId" | "model">> | null | undefined,
): "claudeAgent" | "codex" | null {
  const hint = `${selection?.instanceId ?? ""} ${selection?.model ?? ""}`.toLowerCase();
  if (hint.includes("claude")) return "claudeAgent";
  if (hint.includes("codex") || hint.includes("gpt-")) return "codex";
  return null;
}
