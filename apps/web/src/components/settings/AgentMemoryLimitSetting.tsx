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
  | "linux"
  | "windows"
  | "linux_and_windows";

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
  if (hasLinux && hasWin) return "linux_and_windows";
  if (hasLinux) return "linux";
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
          ? "연결된 macOS 기기에만 이 제한이 적용돼요. Linux는 systemd 메모리 보호가 자동으로 동작하고, Windows는 아직 에이전트 메모리 제한을 지원하지 않아요."
          : "Applies only to connected macOS devices. Linux uses automatic systemd memory protection, and Windows does not support agent memory limits yet."
        : mode === "linux"
          ? ko
            ? "Linux에서는 이 수치 설정 대신 systemd cgroup이 시스템 메모리에 맞춰 에이전트 메모리를 자동으로 보호해요."
            : "On Linux, systemd cgroups automatically protect host memory based on total RAM instead of using this manual limit."
          : mode === "windows"
            ? ko
              ? "Windows에서는 아직 에이전트 메모리 제한 기능을 지원하지 않아요. macOS 기기를 선택하면 기기별 한도를 설정할 수 있어요."
              : "Agent memory limits are not supported on Windows yet. Select a macOS device to configure a per-device limit."
            : ko
              ? "선택한 환경에 macOS 기기가 없어요. Linux는 systemd로 자동 보호되며, Windows는 아직 메모리 제한을 지원하지 않아요."
              : "No macOS devices are in this scope. Linux uses automatic systemd protection, and Windows does not support memory limits yet.";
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
        ) : mode === "linux" ? (
          <Badge variant="secondary">{ko ? "systemd 자동 보호" : "Managed by systemd"}</Badge>
        ) : mode === "windows" ? (
          <Badge variant="outline">{ko ? "Windows 미지원" : "Not supported on Windows"}</Badge>
        ) : (
          <Badge variant="secondary">{ko ? "macOS 기기 없음" : "No macOS devices"}</Badge>
        )
      }
    />
  );
}
