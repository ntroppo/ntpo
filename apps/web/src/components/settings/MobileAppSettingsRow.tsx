import { useGT } from "gt-react";
import { Button } from "../ui/button";
import { SettingsRow } from "./settingsLayout";
import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";

const MOBILE_INSTALL_GUIDE =
  "https://github.com/ntroppo/ntpo/blob/main/docs/user/install.md#mobile-app";

export function MobileAppSettingsRow() {
  const setting = useTranslatedSearchableSetting();
  const gt = useGT();
  return (
    <SettingsRow
      {...setting("mobile-app")}
      description={gt(
        "ntpo for iPhone, iPad and Android is not in the App Store or Google Play yet.",
      )}
      control={
        <Button
          size="sm"
          variant="outline"
          render={<a href={MOBILE_INSTALL_GUIDE} target="_blank" rel="noreferrer noopener" />}
        >
          {gt("How to install")}
        </Button>
      }
    />
  );
}
