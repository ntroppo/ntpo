import { useGT } from "gt-react";
import { Link } from "@tanstack/react-router";
import { useSettingsScope } from "./SettingsScopeContext";
import { Button } from "../ui/button";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";

export function AdvancedSettingsPanel() {
  const gt = useGT();
  const setting = useTranslatedSearchableSetting();
  const { scope, environment } = useSettingsScope();
  const environmentId = environment?.environmentId ?? null;
  const isEnvironmentScope = scope.environmentIds.length === 1 && environmentId !== null;
  return (
    <SettingsPageContainer>
      <SettingsSection title={gt("Diagnostics")}>
        <SettingsRow
          {...setting("diagnostics")}
          description={
            isEnvironmentScope
              ? gt("Inspect processes, resource use, and logs on this environment.")
              : gt("Inspect processes, resource use, and logs on one environment at a time.")
          }
          control={
            <Button
              render={
                <Link to="/settings/diagnostics" search={{ machine: environmentId ?? undefined }} />
              }
              size="sm"
              variant="outline"
            >
              {gt("View diagnostics")}
            </Button>
          }
        />
      </SettingsSection>
    </SettingsPageContainer>
  );
}
