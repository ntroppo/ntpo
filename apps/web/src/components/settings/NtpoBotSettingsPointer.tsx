import { useGT } from "gt-react";
import { useNavigate } from "@tanstack/react-router";
import { Button } from "../ui/button";
import { SettingsRow, SettingsSection } from "./settingsLayout";

export function NtpoBotSettingsPointer() {
  const gt = useGT();
  const navigate = useNavigate();
  return (
    <SettingsSection id="ntpo-bot-pointer" title="ntpo bot">
      <SettingsRow
        title="ntpo bot"
        description={gt("Choose where ntpo bot runs and edit its profile and alerts.")}
        control={
          <Button
            size="sm"
            variant="outline"
            onClick={() => void navigate({ to: "/settings/ntpo-bot", hash: "" })}
          >
            {gt("Open")}
          </Button>
        }
      />
    </SettingsSection>
  );
}
