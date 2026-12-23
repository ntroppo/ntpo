import type { EnvironmentId } from "@ntpo/contracts";
import { useState } from "react";
import { useResearchLocale } from "~/research/i18n";
import { Button } from "../ui/button";
import { useNtpoBotHomeSettings } from "./useNtpoBotHome";

export function BotHomeChange({
  environmentId,
  from,
  to,
  locked,
}: {
  environmentId: EnvironmentId;
  from: string;
  to: string;
  locked: boolean;
}) {
  const ko = useResearchLocale() === "ko";
  const [review, setReview] = useState(false);
  const { resolution, targets, writableIds, changeHome, busy, error } = useNtpoBotHomeSettings();
  const target = targets.find((entry) => entry.environmentId === environmentId);
  const canMove =
    target?.supportsHome &&
    target.supportsBot &&
    target.connected &&
    writableIds.has(environmentId);
  const syncing =
    resolution.state === "unknown" ||
    busy ||
    (resolution.state === "claimed" && resolution.claim.environmentId === environmentId);
  return (
    <div className="grid gap-2 rounded-md border border-border p-3 text-sm leading-relaxed wrap-anywhere">
      <p>
        {ko
          ? `현재 봇 홈은 ${from}이에요. ${to}에서 봇을 만들려면 홈을 옮겨야 해요.`
          : `Bot home is on ${from}. Move it to ${to} to create a bot there.`}
      </p>
      {error && <p role="alert">{error}</p>}
      {syncing ? (
        <p role="status">{ko ? "홈 설정 동기화 중…" : "Syncing bot home…"}</p>
      ) : !canMove ? (
        <p>
          {ko
            ? "연결과 설정 변경 권한을 확인해 주세요."
            : "Check your connection and settings permissions."}
        </p>
      ) : review ? (
        <>
          <p>
            {ko
              ? "연결된 장비 전체에서 기본 봇이 응답하고 새 작업을 받는 위치가 바뀌어요. 기존 대화와 파일은 원래 컴퓨터에 남아요."
              : "This changes where the main bot answers and receives new work across connected computers. Existing conversations and files stay where they are."}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost-muted" size="compact" onClick={() => setReview(false)}>
              {ko ? "유지" : "Keep current home"}
            </Button>
            <Button
              size="compact"
              disabled={locked}
              onClick={() => {
                setReview(false);
                changeHome(environmentId);
              }}
            >
              {ko ? "홈 변경 확인" : "Confirm move"}
            </Button>
          </div>
        </>
      ) : (
        <Button
          className="justify-self-start"
          variant="outline"
          size="compact"
          disabled={locked}
          onClick={() => setReview(true)}
        >
          {ko ? "봇 홈 옮기기" : "Move bot home"}
        </Button>
      )}
    </div>
  );
}
