import { updateClientSettings, useClientSettings } from "~/hooks/useSettings";
import { useResearchLocale } from "~/research/i18n";
import {
  isNtpoFeatureEnabled,
  NTPO_FEATURES,
  OPTIONAL_WORKSPACE_FEATURES,
  readNtpoFeatureOverride,
  setNtpoRuntimeFeatureOverride,
  type NtpoFeatureName,
} from "@ntpo/shared/ntpoFeatures";
import { useGT } from "gt-react";
import { useState } from "react";

import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import { ToolCallVisibilityRow } from "./ToolCallVisibilityRow";

export function BetaSettingsPanel() {
  const gt = useGT();
  return (
    <SettingsPageContainer>
      <SettingsSection id="beta" title={gt("Beta")}>
        <ToolCallVisibilityRow />
      </SettingsSection>
    </SettingsPageContainer>
  );
}

export function OptionalWorkspaceModulesSection() {
  const ko = useResearchLocale() === "ko";
  const rail = useClientSettings((s) => s.destinationRail);
  const gt = useGT();
  const [tick, setTick] = useState(0);
  const [dirty, setDirty] = useState(false);

  const meta: Record<
    (typeof OPTIONAL_WORKSPACE_FEATURES)[number],
    { readonly title: string; readonly description: string }
  > = {
    notes: {
      title: gt("Notes"),
      description: gt("Add a project and thread notes surface alongside your research studies."),
    },
    pullRequests: {
      title: gt("Pull Requests"),
      description: gt("Show GitHub pull request tracking and review guides in the sidebar."),
    },
  };

  const toggle = (feature: NtpoFeatureName, checked: boolean) => {
    setNtpoRuntimeFeatureOverride(
      feature,
      checked === NTPO_FEATURES[feature] ? undefined : checked,
    );
    setTick((n) => n + 1);
    setDirty(true);
  };

  return (
    <SettingsSection id="feature-visibility" title={ko ? "기능 표시" : "Feature visibility"}>
      <p className="px-4 py-3 text-xs text-muted-foreground">
        {ko
          ? "기본 작업 공간은 연구에 집중되어 있어요. 이 기기에서 추가로 표시할 기능을 켜거나 끌 수 있어요."
          : gt(
              "The default workspace stays focused on research studies. Turn on extra platform surfaces here on this device.",
            )}
      </p>
      {(["bot", "decisions"] as const)
        .filter((id) => id !== "bot" || isNtpoFeatureEnabled("inAppBot"))
        .map((id) => {
          const title = id === "bot" ? "ntpo bot" : ko ? "결정사항" : "Decisions";
          return (
            <SettingsRow
              key={id}
              id={"visibility-" + id}
              title={title}
              control={
                <Switch
                  aria-label={title}
                  checked={rail.shown.includes(id)}
                  onCheckedChange={(value) => {
                    const shown = rail.shown.filter((key) => key !== id);
                    void updateClientSettings({
                      destinationRail: {
                        order: rail.order,
                        hidden: rail.hidden.filter((key) => key !== id),
                        shown: value ? [...shown, id] : shown,
                      },
                    });
                  }}
                />
              }
            />
          );
        })}
      {OPTIONAL_WORKSPACE_FEATURES.map((feature) => {
        const envPinned = readNtpoFeatureOverride(feature) !== undefined;
        const enabled = tick >= 0 && isNtpoFeatureEnabled(feature);
        const info = meta[feature];
        return (
          <SettingsRow
            key={feature}
            id={`optional-module-${feature}`}
            title={info.title}
            description={
              envPinned
                ? `${info.description} ${gt("Controlled by an environment variable.")}`
                : info.description
            }
            control={
              <Switch
                disabled={envPinned}
                checked={enabled}
                onCheckedChange={(checked) => toggle(feature, Boolean(checked))}
                aria-label={info.title}
              />
            }
          />
        );
      })}
      {dirty ? (
        <div className="flex items-center justify-between gap-2 px-4 py-3 text-xs text-muted-foreground">
          <span>{gt("Reload the window to update navigation routes and sidebar tabs.")}</span>
          <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
            {gt("Reload now")}
          </Button>
        </div>
      ) : null}
    </SettingsSection>
  );
}
