import { expandHomePath } from "@ntpo/provider-core/server/pathExpansion";
import type * as Path from "effect/Path";

export const codexExecutionHome = (
  path: Path.Path,
  userHome: string,
  input: {
    readonly home?: string | undefined;
    readonly cwd: string;
    readonly environment: NodeJS.ProcessEnv;
  },
) =>
  path.resolve(
    input.cwd,
    expandHomePath(
      input.home || input.environment.CODEX_HOME || path.join(userHome, ".codex"),
      userHome,
    ),
  );

const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

export function readEffectiveBaseUrl(
  config: unknown,
  environment: NodeJS.ProcessEnv,
): string | undefined {
  const root = record(config);
  if (!root) return undefined;
  const provider = root.model_provider ?? "openai";
  const selected =
    typeof provider === "string" ? record(record(root.model_providers)?.[provider]) : undefined;
  const configured = root.openai_base_url ?? selected?.base_url;
  if (
    provider === "openai" &&
    environment.OPENAI_BASE_URL !== undefined &&
    configured !== environment.OPENAI_BASE_URL
  )
    return undefined;
  const base =
    provider === "openai" ? (configured ?? "https://api.openai.com/v1") : selected?.base_url;
  if (typeof base !== "string") return undefined;
  try {
    const url = new URL(base);
    return url.username || url.password || url.search || url.hash
      ? undefined
      : url.toString().replace(/\/+$/, "");
  } catch {
    return undefined;
  }
}
