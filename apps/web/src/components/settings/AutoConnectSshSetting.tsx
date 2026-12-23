import { useResearchLocale } from "~/research/i18n";
import { useAutoConnectSshDevices } from "~/state/registeredSshHosts";
import { Switch } from "../ui/switch";
import { SettingsRow } from "./settingsLayout";

export function AutoConnectSshSetting() {
  const ko = useResearchLocale() === "ko";
  const [enabled, setEnabled] = useAutoConnectSshDevices();
  const title = ko ? "SSH 기기 자동 연결" : "Connect SSH devices automatically";
  return (
    <SettingsRow
      id="auto-connect-ssh-devices"
      title={title}
      description={
        ko
          ? "앱을 켜면 등록된 기기에 연결하고, 연결하지 못하면 자동으로 다시 시도해요."
          : "Connects registered devices when ntpo starts, and tries again when one can't be reached."
      }
      control={<Switch aria-label={title} checked={enabled} onCheckedChange={setEnabled} />}
    />
  );
}
