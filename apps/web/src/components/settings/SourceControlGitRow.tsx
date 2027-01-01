import type { BackgroundActivitySettings, VcsDiscoveryItem } from "@ntpo/contracts";
import {
  getBackgroundActivityBaseProfile,
  getBackgroundActivityPresetSettings,
  resolveServerBackgroundActivitySettings,
} from "@ntpo/shared/backgroundActivitySettings";
import * as Duration from "effect/Duration";
import { useGT, useLocale } from "gt-react";

import { formatRemainingDuration } from "../../timestampFormat";
import { GitIcon } from "../Icons";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SettingsSearchTarget } from "./settingsLayout";
import { searchableSetting } from "./settingsSearch";
import { discoveredVersion } from "./sourceControlDiscovery.logic";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

const FETCH_INTERVAL_SECONDS = [0, 30, 60, 300, 900];

function withFetchInterval(current: BackgroundActivitySettings, seconds: number | undefined) {
  const { automaticGitFetchInterval: _replaced, ...overrides } = current.overrides;
  return {
    backgroundActivity: {
      schemaVersion: 1 as const,
      profile: "custom" as const,
      baseProfile: getBackgroundActivityBaseProfile(current),
      overrides: {
        ...overrides,
        ...(seconds === undefined ? {} : { automaticGitFetchInterval: Duration.seconds(seconds) }),
      },
    },
  };
}

function GitFetchInterval() {
  const gt = useGT();
  const locale = useLocale();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const current = Duration.toSeconds(
    resolveServerBackgroundActivitySettings(settings).automaticGitFetchInterval,
  );
  const preset = Duration.toSeconds(
    getBackgroundActivityPresetSettings(
      getBackgroundActivityBaseProfile(settings.backgroundActivity),
    ).automaticGitFetchInterval,
  );
  const choices = [...new Set([...FETCH_INTERVAL_SECONDS, preset, current])].sort((a, b) => a - b);
  const label = (seconds: number) =>
    seconds === 0
      ? gt("Never")
      : gt("Every {time}", { time: formatRemainingDuration(seconds * 1000, locale) });
  return (
    <SettingsSearchTarget
      id={searchableSetting("git-fetch-interval").id}
      className="flex shrink-0 items-center gap-2"
    >
      <span className="text-xs text-muted-foreground">{gt("Check for remote changes")}</span>
      <Select
        value={current}
        onValueChange={(value) => {
          if (value === null || value === current) return;
          updateSettings(
            withFetchInterval(settings.backgroundActivity, value === preset ? undefined : value),
          );
        }}
      >
        <SelectTrigger variant="soft" aria-label={gt("Check for remote changes")}>
          <SelectValue>{label}</SelectValue>
        </SelectTrigger>
        <SelectPopup align="end" alignItemWithTrigger={false}>
          {choices.map((seconds) => (
            <SelectItem key={seconds} value={seconds}>
              {label(seconds)}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </SettingsSearchTarget>
  );
}

export function SourceControlGitRow({ item }: { readonly item: VcsDiscoveryItem }) {
  const gt = useGT();
  const installed = item.status === "available";
  const version = discoveredVersion(item.version);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 sm:px-4">
      <GitIcon className="size-4.5 shrink-0" aria-hidden />
      <div className="min-w-32 flex-1">
        <p className="text-sm font-medium text-foreground">{item.label}</p>
        <p className="text-xs text-muted-foreground">
          {!installed
            ? gt("Git is not installed. Install it from git-scm.com, then rescan.")
            : version === null
              ? gt("Installed")
              : gt("{version} installed", { version })}
        </p>
      </div>
      {installed ? <GitFetchInterval /> : null}
    </div>
  );
}
