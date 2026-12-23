import type { NtpoBotAvailability, NtpoBotRemoval } from "@ntpo/client-runtime/ntpoBot";
import { Link } from "@tanstack/react-router";

import { NTPO_BOT_PATH } from "~/globalAgentRoute";
import { Button } from "../ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { NtpoBotAvatar } from "./NtpoBotAvatar";
import { useNtpoBotName, useNtpoBotPicture } from "./ntpoBotMemberContext";

export function NtpoBotRemovedNotice({
  removal,
  availability,
  onRetryAvailability,
  canOpenCurrentBot,
  onUnarchive,
  onRestore,
  memberName,
  onCheckAgain,
}: {
  readonly removal: Exclude<NtpoBotRemoval, null>;
  readonly availability: NtpoBotAvailability;
  readonly onRetryAvailability: (() => void) | undefined;
  readonly canOpenCurrentBot: boolean;
  readonly onUnarchive: (() => void) | undefined;
  readonly onRestore: (() => void) | undefined;
  readonly memberName: string | null;
  readonly onCheckAgain: (() => void) | undefined;
}) {
  const picture = useNtpoBotPicture();
  const botName = useNtpoBotName();
  if (memberName !== null) {
    return (
      <Empty className="min-h-0 flex-1">
        <EmptyHeader className="max-w-md">
          <NtpoBotAvatar
            size="lg"
            emoji={picture.emoji}
            accent={picture.accent}
            className="mx-auto mb-4"
          />
          <EmptyTitle>{memberName} was deleted</EmptyTitle>
          <EmptyDescription>
            Its conversation is archived. Restore it to keep chatting here.
          </EmptyDescription>
        </EmptyHeader>
        {onRestore !== undefined ? (
          <EmptyContent>
            <div className="flex justify-center">
              <Button size="sm" variant="outline" onClick={onRestore}>
                Restore
              </Button>
            </div>
          </EmptyContent>
        ) : null}
      </Empty>
    );
  }
  if (removal === "unchecked") {
    return (
      <Empty className="min-h-0 flex-1">
        <EmptyHeader className="max-w-md">
          <NtpoBotAvatar
            size="lg"
            emoji={picture.emoji}
            accent={picture.accent}
            className="mx-auto mb-4"
          />
          <EmptyTitle>Couldn't check this chat</EmptyTitle>
          <EmptyDescription>
            It may have been archived or deleted. Check again to find out.
          </EmptyDescription>
        </EmptyHeader>
        {onCheckAgain !== undefined ? (
          <EmptyContent>
            <div className="flex justify-center">
              <Button size="sm" variant="outline" onClick={onCheckAgain}>
                Check again
              </Button>
            </div>
          </EmptyContent>
        ) : null}
      </Empty>
    );
  }
  const replacementFailed =
    removal === "deleted" &&
    !canOpenCurrentBot &&
    (availability.kind === "error" ||
      availability.kind === "legacy_active" ||
      availability.kind === "ready");
  const description = canOpenCurrentBot
    ? `${botName} keeps going in its current chat.`
    : removal === "archived"
      ? `Unarchive it to keep chatting with ${botName} here.`
      : replacementFailed
        ? `Couldn't start a new ${botName} chat.`
        : availability.kind === "connecting"
          ? `${botName} is starting a new chat.`
          : `Reconnect to start a new ${botName} chat.`;
  return (
    <Empty className="min-h-0 flex-1">
      <EmptyHeader className="max-w-md">
        <NtpoBotAvatar
          size="lg"
          emoji={picture.emoji}
          accent={picture.accent}
          className="mx-auto mb-4"
        />
        <EmptyTitle>
          {removal === "archived" ? "This chat is archived" : "This chat was deleted"}
        </EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {canOpenCurrentBot ||
      onUnarchive !== undefined ||
      (replacementFailed && onRetryAvailability) ? (
        <EmptyContent>
          <div className="flex justify-center">
            {canOpenCurrentBot ? (
              <Button size="sm" variant="outline" render={<Link to={NTPO_BOT_PATH} />}>
                Open ntpo bot
              </Button>
            ) : onUnarchive !== undefined ? (
              <Button size="sm" variant="outline" onClick={onUnarchive}>
                Unarchive
              </Button>
            ) : (
              <Button size="sm" variant="outline" onClick={onRetryAvailability}>
                Try again
              </Button>
            )}
          </div>
        </EmptyContent>
      ) : null}
    </Empty>
  );
}
