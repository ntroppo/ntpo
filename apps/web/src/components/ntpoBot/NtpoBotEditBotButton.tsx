import { useAtomValue } from "@effect/atom-react";
import type { BotProfile } from "@ntpo/contracts";
import { Atom } from "effect/reactivity";
import { useContext, useState } from "react";

import { PencilIcon } from "../solar";
import { Button } from "../ui/button";
import { channelEnvironment } from "~/state/channels";
import { useEnvironment } from "~/state/environments";
import { NtpoBotEditBotDialog } from "./NtpoBotEditBotDialog";
import { NtpoBotMainProfileContext, NtpoBotMemberContext } from "./ntpoBotMemberContext";

const NO_PERMISSION = Atom.make(false);

/** Profile editing stays available wherever this bot can be edited. */
export function NtpoBotEditBotButton() {
  const member = useContext(NtpoBotMemberContext);
  const main = useContext(NtpoBotMainProfileContext);
  const bot = member ?? main;
  const presentation = useEnvironment(bot?.environmentId ?? null);
  const supported =
    bot !== null &&
    presentation?.serverConfig?.environment.capabilities.ntpoBotProfileEdit === true;
  const canEdit = useAtomValue(
    supported ? channelEnvironment.updateBot.permissionAtom(bot.environmentId) : NO_PERMISSION,
  );
  const [editing, setEditing] = useState<BotProfile | null>(null);
  if (bot === null || !canEdit) return null;
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Edit bot"
        onClick={() => setEditing(bot)}
      >
        <PencilIcon aria-hidden />
      </Button>
      {editing !== null ? (
        <NtpoBotEditBotDialog bot={editing} canSubmit onClose={() => setEditing(null)} />
      ) : null}
    </>
  );
}
