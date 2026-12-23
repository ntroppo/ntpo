import { useLocale } from "gt-react";
import { useEffect, useState } from "react";
import { canReloadDesktop, markDesktopRetry } from "../../environments/primary/desktopAuth";
import { Button } from "../ui/button";
import { StandalonePage, StandalonePageHeader } from "../ui/standalone-page";

export function DesktopReconnect() {
  const ko = useLocale() === "ko";
  const [retrying, setRetrying] = useState(canReloadDesktop);
  // oxlint-disable-next-line ntpo/react-effect-budget -- Reload once to reinitialize Electron preload after a failed startup.
  useEffect(() => {
    if (!retrying) return;
    const timer = window.setTimeout(() => {
      if (canReloadDesktop() && markDesktopRetry()) window.location.reload();
      else setRetrying(false);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [retrying]);

  return (
    <StandalonePage tone="pairing">
      <StandalonePageHeader
        eyebrow={<span className="normal-case">ntpo</span>}
        title={
          retrying
            ? ko
              ? "다시 연결하는 중…"
              : "Reconnecting…"
            : ko
              ? "이 컴퓨터에 연결할 수 없어요"
              : "Couldn’t connect to this computer"
        }
        description={
          retrying
            ? ko
              ? "앱과 로컬 서버의 연결을 확인하고 있어요."
              : "Checking the connection to the local server."
            : ko
              ? "문제가 계속되면 ntpo를 종료한 뒤 다시 열어 주세요."
              : "If this continues, quit ntpo and open it again."
        }
      />
      {!retrying && (
        <div className="mt-5">
          <Button size="sm" onClick={() => window.location.reload()}>
            {ko ? "다시 연결" : "Reconnect"}
          </Button>
        </div>
      )}
    </StandalonePage>
  );
}
