import { useGT } from "gt-react";
import { useState } from "react";
import { useResearchLocale } from "~/research/i18n";
import { Badge } from "../ui/badge";
import { Input } from "../ui/input";
import { ScopedSwitch } from "./ScopedSwitch";
import { useOptionalSettingsScope } from "./SettingsScopeContext";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";
import {
  useScopedSettings,
  useScopedSettingsWriteAllowed,
  useUpdateScopedSettings,
} from "./useScopedSettings";

export type AgentMemoryPlatformMode =
  | "macos"
  | "mixed_with_macos"
  | "automatic"
  | "automatic_except_windows"
  | "windows";

export function resolveAgentMemoryPlatformMode(
  platforms: ReadonlyArray<string>,
): AgentMemoryPlatformMode {
  const known = new Set(
    platforms.filter((os) => os === "darwin" || os === "linux" || os === "win32"),
  );
  if (known.size === 0) return "macos";
  const hasMac = known.has("darwin");
  const hasLinux = known.has("linux");
  const hasWin = known.has("win32");
  if (hasMac && (hasLinux || hasWin)) return "mixed_with_macos";
  if (hasMac) return "macos";
  if (hasLinux) return hasWin ? "automatic_except_windows" : "automatic";
  if (hasWin) return "windows";
  return "macos";
}

export function AgentMemoryLimitSetting() {
  const setting = useTranslatedSearchableSetting();
  const gt = useGT();
  const ko = useResearchLocale() === "ko";
  const scope = useOptionalSettingsScope();
  const platforms =
    scope?.connectedEnvironments.flatMap((env) =>
      env.serverConfig ? [env.serverConfig.environment.platform.os] : [],
    ) ?? [];
  const mode = resolveAgentMemoryPlatformMode(platforms);
  const editable = mode === "macos" || mode === "mixed_with_macos";
  const value = useScopedSettings((settings) => settings.agentMemoryLimitGiB);
  const update = useUpdateScopedSettings();
  const allowed = useScopedSettingsWriteAllowed();
  const [draft, setDraft] = useState(String(value ?? 16));
  const [source, setSource] = useState(value);
  if (source !== value) {
    setSource(value);
    setDraft(String(value ?? 16));
  }
  const commit = () => {
    const parsed = Number(draft);
    if (
      draft !== "" &&
      Number.isInteger(parsed) &&
      parsed >= 0 &&
      parsed <= 1024 &&
      parsed !== value
    )
      update({ agentMemoryLimitGiB: parsed }, { onFailed: () => setDraft(String(value ?? 16)) });
    else setDraft(String(value ?? 16));
  };
  const description =
    mode === "macos"
      ? gt(
          "On macOS, stop an agent that exceeds its limit. Automatic uses half of memory, up to 16 GiB; 0 turns the limit off.",
        )
      : mode === "mixed_with_macos"
        ? ko
          ? "여기서 정한 한도는 macOS 기기에만 적용돼요."
          : "This limit applies only to macOS devices."
        : mode === "windows"
          ? ko
            ? "Windows 기기에서는 아직 쓸 수 없어요."
            : "Not available on Windows devices yet."
          : mode === "automatic"
            ? ko
              ? "에이전트가 메모리를 너무 많이 쓰지 않도록 자동으로 막아요."
              : "Agents are automatically kept from using too much memory."
            : ko
              ? "에이전트가 메모리를 너무 많이 쓰지 않도록 자동으로 막아요. Windows 기기에는 아직 적용되지 않아요."
              : "Agents are automatically kept from using too much memory, except on Windows devices for now.";
  return (
    <SettingsRow
      {...setting("agent-memory-limit")}
      serverScoped
      settingKeys={["agentMemoryLimitGiB"]}
      description={description}
      resetAction={
        editable && value !== null ? (
          <SettingResetButton
            label={gt("agent memory limit")}
            onClick={() => update({ agentMemoryLimitGiB: null })}
          />
        ) : null
      }
      control={
        editable ? (
          <div className="flex flex-wrap items-center gap-2">
            {mode === "mixed_with_macos" ? (
              <Badge variant="secondary" size="sm">
                {ko ? "macOS 적용" : "macOS only"}
              </Badge>
            ) : null}
            <span>{gt("Automatic")}</span>
            <ScopedSwitch
              settingKeys={["agentMemoryLimitGiB"]}
              checked={value === null}
              aria-label={gt("Automatic agent memory limit")}
              onCheckedChange={(checked) => update({ agentMemoryLimitGiB: checked ? null : 16 })}
            />
            <Input
              size="sm"
              type="number"
              min={0}
              max={1024}
              step={1}
              className="w-24"
              value={value === null ? "" : draft}
              placeholder={value === null ? gt("Auto") : undefined}
              disabled={!allowed || value === null}
              aria-label={gt("Agent memory limit in GiB")}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={commit}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commit();
                } else if (event.key === "Escape") {
                  setDraft(String(value ?? 16));
                }
              }}
            />
            <span>GiB</span>
          </div>
        ) : mode === "windows" ? (
          <Badge variant="outline">{ko ? "지원 안 함" : "Not supported"}</Badge>
        ) : (
          <Badge variant="secondary">{ko ? "자동" : "Automatic"}</Badge>
        )
      }
    />
  );
}
