import { useGT } from "gt-react";
import { NtpoBotStatusCard } from "../ntpoBot/NtpoBotStatusCard";
import { useBotRoster, useBotThreads } from "../ntpoBot/useBotRoster";
import { useNtpoBotHomeSettings } from "../ntpoBot/useNtpoBotHome";
import { useEnvironment } from "~/state/environments";
import { SettingsSection } from "./settingsLayout";

export function NtpoBotStatusSettings() {
  const gt = useGT();
  const { supported: homeSupported, resolution } = useNtpoBotHomeSettings();
  const environmentId = resolution.state === "claimed" ? resolution.claim.environmentId : null;
  const presentation = useEnvironment(environmentId);
  const listsTasks =
    presentation?.connection.phase === "connected" &&
    presentation.serverConfig?.environment.capabilities.ntpoBotTaskThreads === true;

  const threads = useBotThreads(environmentId, null);
  const { groups } = useBotRoster();
  if (!homeSupported) return null;
  return (
    <SettingsSection id="ntpo-bot-status" title={gt("Status")}>
      <NtpoBotStatusCard
        className="px-3 py-3 sm:px-4"
        environmentId={environmentId}
        member={null}
        botName={groups.main?.name ?? "ntpo bot"}
        turnsWaiting={threads.turnsWaiting}
        rows={
          !listsTasks
            ? "unavailable"
            : threads.failed
              ? "failed"
              : threads.loaded
                ? threads.rows
                : null
        }
      />
    </SettingsSection>
  );
}
