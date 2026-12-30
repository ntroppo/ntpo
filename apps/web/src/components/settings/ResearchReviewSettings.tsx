import type { ResearchReviewStart } from "@ntpo/contracts";
import { createModelSelection } from "@ntpo/shared/model";
import { msg, useGT, useMessages } from "gt-react";
import { ResearchEnvironmentProvider, useResearchResource } from "~/research/context";
import { useResearchLocale } from "~/research/i18n";
import { ReviewRouteSelect, routeKey } from "~/research/study/ReviewRouteSelect";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { ScopedSwitch } from "./ScopedSwitch";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingResetButton, SettingsRow, SettingsSection } from "./settingsLayout";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useScopedSettingsWriteAllowed,
  useUpdateScopedSettings,
} from "./useScopedSettings";
import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";

const START_OPTIONS: ReadonlyArray<{
  readonly value: ResearchReviewStart;
  readonly label: string;
  readonly description: string;
}> = [
  {
    value: "manual",
    label: msg("When I start one"),
    description: msg("Runs only when you press the button (default)"),
  },
  {
    value: "auto",
    label: msg("When an experiment finishes"),
    description: msg("Every experiment uses the model"),
  },
  {
    value: "per_study",
    label: msg("Choose for each study"),
    description: msg("Turn automatic review on or off in the decision flow"),
  },
];

function ReviewModelControl() {
  const gt = useGT();
  const ko = useResearchLocale() === "ko";
  const selection = useScopedSettings((settings) => settings.researchReviewModelSelection);
  const update = useUpdateScopedSettings();
  const allowed = useScopedSettingsWriteAllowed();
  const models = useResearchResource("masterModels", (calls) => calls.masterModels({}));
  const routes = models.value ?? [];
  const shown = selection ?? routes[0];
  const missing =
    selection !== null &&
    models.value !== null &&
    !routes.some((route) => routeKey(route) === routeKey(selection));
  if (!shown)
    return (
      <span className="text-sm text-muted-foreground">
        {models.loading ? gt("Loading models") : gt("No review models available.")}
      </span>
    );
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
      {missing && (
        <span className="text-detail text-warning-foreground">{gt("Not available now")}</span>
      )}
      <ReviewRouteSelect
        soft
        routes={routes}
        route={shown}
        disabled={!allowed || routes.length === 0}
        ko={ko}
        onChange={(key) => {
          const route = routes.find((candidate) => routeKey(candidate) === key);
          if (route)
            update({
              researchReviewModelSelection: createModelSelection(route.instanceId, route.model),
            });
        }}
      />
    </div>
  );
}

export function ResearchReviewSettings() {
  const gt = useGT();
  const m = useMessages();
  const setting = useTranslatedSearchableSetting();
  const { environment } = useSettingsScope();
  const settings = useScopedSettings();
  const update = useUpdateScopedSettings();
  const allowed = useScopedSettingsWriteAllowed();
  const mixedStart = useScopedSettingsMixed(["researchReviewStart"]);
  const environmentId = environment?.environmentId;
  const startRow = setting("research-review-start");
  const hideRow = setting("research-review-hides-conclusion");
  return (
    <SettingsSection title={gt("Experiment review")}>
      <SettingsRow
        serverScoped
        settingKeys={["researchReviewModelSelection"]}
        {...setting("research-review-model")}
        description={gt("Preselected on review cards. You can choose another model on each card.")}
        resetAction={
          settings.researchReviewModelSelection === null ? null : (
            <SettingResetButton
              label={gt("default experiment review model")}
              onClick={() => update({ researchReviewModelSelection: null })}
            />
          )
        }
        control={
          environmentId === undefined ? (
            <span className="text-sm text-muted-foreground">
              {gt("No review models available.")}
            </span>
          ) : (
            <ResearchEnvironmentProvider environmentId={environmentId}>
              <ReviewModelControl />
            </ResearchEnvironmentProvider>
          )
        }
      />
      <SettingsRow
        serverScoped
        settingKeys={["researchReviewStart"]}
        {...startRow}
        control={
          <Select<ResearchReviewStart>
            value={mixedStart ? null : settings.researchReviewStart}
            disabled={!allowed}
            onValueChange={(value) => {
              if (value !== null) update({ researchReviewStart: value });
            }}
          >
            <SelectTrigger variant="soft" aria-label={startRow.title}>
              <SelectValue>
                {(value: ResearchReviewStart | null) => {
                  const option = START_OPTIONS.find((item) => item.value === value);
                  return option ? m(option.label) : gt("Mixed");
                }}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {START_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value} label={m(option.label)}>
                  <span className="flex min-w-0 flex-col py-0.5">
                    <span>{m(option.label)}</span>
                    <span className="text-meta text-muted-foreground">{m(option.description)}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      <SettingsRow
        serverScoped
        settingKeys={["researchReviewHidesConclusion"]}
        {...hideRow}
        description={gt("The model sees the measurements and evidence without the conclusion.")}
        control={
          <ScopedSwitch
            settingKeys={["researchReviewHidesConclusion"]}
            aria-label={hideRow.title}
            checked={settings.researchReviewHidesConclusion}
            disabled={!allowed}
            onCheckedChange={(checked) => update({ researchReviewHidesConclusion: checked })}
          />
        }
      />
    </SettingsSection>
  );
}
