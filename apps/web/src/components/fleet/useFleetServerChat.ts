import type { EnvironmentId } from "@ntpo/contracts";
import { useState } from "react";

import { useOpenServerChat, type QuickChatDriver } from "~/hooks/useOpenServerChat";
import { usePrimaryEnvironmentId } from "~/state/environments";

/** Starts a chat that works on one server. */
export function useFleetServerChat({
  environmentId,
  sshAlias,
  ko,
}: {
  readonly environmentId: EnvironmentId | null;
  readonly sshAlias: string | null;
  readonly ko: boolean;
}) {
  const { openServerChat, opening } = useOpenServerChat();
  const primary = usePrimaryEnvironmentId();
  const [failed, setFailed] = useState(false);
  // A server without its own ntpo is reached over SSH by an agent on this device.
  const overSsh = environmentId === null && sshAlias !== null;
  const target = environmentId ?? (overSsh ? primary : null);

  async function chat(driver?: QuickChatDriver) {
    if (target === null) return;
    setFailed(false);
    try {
      const opened = await openServerChat({
        environmentId: target,
        ...(driver ? { driver } : {}),
        ...(overSsh
          ? {
              initialPrompt: ko
                ? `SSH 서버 ${sshAlias}에 접속해서 작업해 주세요.\n`
                : `Work on the SSH server ${sshAlias}.\n`,
            }
          : {}),
      });
      if (!opened) setFailed(true);
    } catch {
      setFailed(true);
    }
  }

  return {
    available: target !== null,
    target,
    opening,
    chat,
    error: !failed
      ? null
      : ko
        ? "대화를 열지 못했어요. 서버 연결을 확인하고 다시 시도해 주세요."
        : "Could not open the chat. Check the server connection and try again.",
  };
}
