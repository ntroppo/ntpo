import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";
import { useGT } from "gt-react";
import { useNtpoBotHomeSettings } from "../ntpoBot/useNtpoBotHome";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { NtpoBotModelSettings } from "./NtpoBotModelSettings";
import { SettingsRow, SettingsSection } from "./settingsLayout";

export function NtpoBotSettings() {
  const gt = useGT();
  const localizedSetting = useTranslatedSearchableSetting();
  const { supported, resolution, targets, environments, writableIds, busy, error, changeHome } =
    useNtpoBotHomeSettings();
  if (!supported) return null;
  const options = targets.filter(
    (target) => target.connected && target.supportsHome && target.supportsBot,
  );
  const claim = resolution.state === "claimed" ? resolution.claim : null;
  const label = (id: string) =>
    environments.find((entry) => entry.environmentId === id)?.label ?? id;
  const valueLabel =
    resolution.state === "unknown"
      ? gt("Loading…")
      : claim === null
        ? gt("Not chosen yet")
        : resolution.state === "claimed" && !resolution.homeKnown
          ? gt("Not connected ({id})", { id: claim.environmentId.slice(0, 8) })
          : resolution.state === "claimed" && !resolution.homeConnected
            ? gt("Waiting for {environment}", { environment: label(claim.environmentId) })
            : label(claim.environmentId);
  return (
    <SettingsSection id="ntpo-bot" title="ntpo bot">
      <SettingsRow
        {...localizedSetting("ntpo-bot-home")}
        description={gt("The computer where ntpo bot answers and receives work.")}
        status={error}
        control={
          <Select
            value={claim?.environmentId ?? null}
            disabled={
              busy ||
              resolution.state === "unknown" ||
              !options.some((target) => writableIds.has(target.environmentId))
            }
            onValueChange={(value) => {
              const target = options.find((entry) => entry.environmentId === value);
              if (target) changeHome(target.environmentId);
            }}
          >
            <SelectTrigger variant="soft" aria-label={gt("ntpo bot runs on")}>
              <SelectValue>{valueLabel}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {options.map((target) => (
                <SelectItem
                  key={target.environmentId}
                  value={target.environmentId}
                  disabled={!writableIds.has(target.environmentId)}
                >
                  {label(target.environmentId)}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      <NtpoBotModelSettings />
    </SettingsSection>
  );
}
