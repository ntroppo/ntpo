import type { useGT } from "gt-react";
import {
  AntigravitySettings,
  ClaudeSettings,
  CodexSettings,
  ProviderDriverKind,
} from "@ntpo/contracts";
import { makeProviderClientRegistry } from "@ntpo/provider-core/client";
import { cursorClient, cursorCloudClient } from "@ntpo/provider-cursor/client";
import { claudeCloudClient } from "@ntpo/provider-claude-cloud/client";
import { grokClient } from "@ntpo/provider-grok/client";
import { openCodeClient } from "@ntpo/provider-opencode/client";
import { piClient } from "@ntpo/provider-pi/client";

export const providerClients = makeProviderClientRegistry([
  {
    driverKind: ProviderDriverKind.make("codex"),
    label: "Codex",
    settingsSchema: CodexSettings,
  },
  {
    driverKind: ProviderDriverKind.make("claudeAgent"),
    label: "Claude",
    settingsSchema: ClaudeSettings,
  },
  cursorClient,
  cursorCloudClient,
  claudeCloudClient,
  grokClient,
  openCodeClient,
  {
    driverKind: ProviderDriverKind.make("antigravity"),
    label: "Antigravity",
    settingsSchema: AntigravitySettings,
  },
  piClient,
]);

export function providerBadgeLabel(label: string, gt: ReturnType<typeof useGT>): string {
  switch (label) {
    case "Cloud":
      return gt("Cloud", { $context: "Provider hosted in the cloud" });
    case "Beta":
      return gt("Beta", { $context: "Provider in beta testing" });
    default:
      return label;
  }
}
