import type { V2TurnStartParams__AdditionalContextEntry } from "effect-codex-app-server/schema";
import {
  buildRuntimeInstructions,
  COMPUTER_USE_INSTRUCTION_SECTIONS,
  SCREEN_CODE_INSTRUCTION_SECTIONS,
} from "@ntpo/provider-core/server/runtimeInstructions";

import {
  ntpoBrowserInstructions,
  ntpoOrchestrationSections,
} from "@ntpo/provider-core/server/orchestrationInstructions";
import type { ChatVisualizationMode } from "@ntpo/contracts/settings";
import { buildChatVisualizationInstructions } from "@ntpo/provider-core/server/chatVisualizationInstructions";
import { NTPO_DEVELOPMENT_INSTRUCTIONS } from "@ntpo/provider-core/server/developmentInstructions";

/** Codex silently truncates additionalContext values over 1,000 tokens, counted as UTF-8 bytes / 4. */
export const CODEX_ADDITIONAL_CONTEXT_VALUE_MAX_BYTES = 4_000;

const NTPO_DEVICE_TOOL_INSTRUCTIONS = `## NTPO devices

For iOS Simulator or Android Emulator work, run \`device.list\`, then \`device.open\` so the user can watch in their Device panel. Drive the device with the \`agent-device\` launcher path, host config, and session flags that \`device.open\` returns, on every command; prefer \`agent-device snapshot -i\` refs over coordinates, and use \`device.screenshot\` to see the screen. \`xcrun simctl\` and \`adb\` stay available for builds, logs, and anything else. If \`device.list\` reports a platform unavailable, say so.`;

export interface NtpoToolAvailability {
  readonly browser: boolean;
  readonly device: boolean;
  readonly nativeSubagents?: boolean;
  /** The managed `cua-driver` MCP server is attached to this turn. */
  readonly computerUse?: boolean;
  readonly screenCode?: boolean;
  readonly screenCodeSkillPath?: string | undefined;
}

const normalizeAvailability = (
  availability: boolean | NtpoToolAvailability,
): NtpoToolAvailability =>
  typeof availability === "boolean" ? { browser: availability, device: false } : availability;

/**
 * Describing `preview_*` or `device_*` tools that aren't in the turn's tool list would be worse
 * than saying nothing: the instructions actively steer the model away from Playwright,
 * agent-browser, and raw simctl/adb, so leaving them in would talk it out of the only automation
 * it still has.
 */
const toolInstructions = (tools: NtpoToolAvailability): string =>
  [ntpoBrowserInstructions(tools.browser), tools.device ? NTPO_DEVICE_TOOL_INSTRUCTIONS : ""]
    .filter(Boolean)
    .join("\n\n");

/** Sent on every turn, with or without ntpo MCP; the discipline does not depend on ntpo's tools. */
export function buildCodexDevelopmentContext(): Record<
  string,
  V2TurnStartParams__AdditionalContextEntry
> {
  return { ntpo_code_development: { kind: "application", value: NTPO_DEVELOPMENT_INSTRUCTIONS } };
}

export function buildCodexVisualizationContext(
  mode?: ChatVisualizationMode | undefined,
): Record<string, V2TurnStartParams__AdditionalContextEntry> {
  if (mode === undefined) return {};
  const value = buildChatVisualizationInstructions(mode);
  return value === null ? {} : { ntpo_code_visualization: { kind: "application", value } };
}

export interface CodexRuntimeInfo {
  readonly model: string;
  readonly modelName?: string | undefined;
  readonly reasoningEffort?: string | undefined;
}

/** Keep this outside collaboration mode; model-catalog mode text overrides client developer_instructions. */
export function buildCodexAdditionalContext(
  runtime: CodexRuntimeInfo,
  toolsAvailable: boolean | NtpoToolAvailability = true,
): Record<string, V2TurnStartParams__AdditionalContextEntry> {
  const availability = normalizeAvailability(toolsAvailable);
  const tools = toolInstructions(availability);
  // Split values to fit per-entry caps; number keys because Codex emits them in key order.
  return {
    ...buildCodexDevelopmentContext(),
    ...Object.fromEntries(
      ntpoOrchestrationSections("tools.mcp__ntpo__", availability.nativeSubagents).map(
        (section, index) => [
          `ntpo_code_orchestration_${String(index + 1).padStart(2, "0")}`,
          { kind: "application" as const, value: section },
        ],
      ),
    ),
    ntpo_code_runtime: {
      kind: "application",
      value: buildRuntimeInstructions({ harness: "Codex", ...runtime }),
    },
    // Its own entries keep the runtime entry and each skill section under the per-entry cap.
    ...(typeof toolsAvailable !== "boolean" && toolsAvailable.computerUse === true
      ? Object.fromEntries(
          COMPUTER_USE_INSTRUCTION_SECTIONS.map((section, index) => [
            `ntpo_code_runtime_computer_use_${String(index + 1).padStart(2, "0")}`,
            { kind: "application" as const, value: section },
          ]),
        )
      : {}),
    ...(typeof toolsAvailable !== "boolean" && toolsAvailable.screenCode === true
      ? Object.fromEntries(
          SCREEN_CODE_INSTRUCTION_SECTIONS.map((section, index) => [
            `ntpo_code_runtime_screen_code_${String(index + 1).padStart(2, "0")}`,
            {
              kind: "application" as const,
              value:
                section +
                (toolsAvailable.screenCodeSkillPath
                  ? ` Read the screen-code skill at ${toolsAvailable.screenCodeSkillPath.replaceAll(/\s+/g, " ").trim()} before the first cell.`
                  : ""),
            },
          ]),
        )
      : {}),
    ntpo_code_tools: { kind: "application", value: tools },
  };
}
