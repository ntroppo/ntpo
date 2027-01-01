import type { ChatScreen } from "@ntpo/contracts";
import { useGT } from "gt-react";

import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { useNewChatScreen } from "./newChatScreen";

/** Chat or Terminal, for the chat about to start. */
export function ChatScreenToggle({
  value,
  disabled,
  onChange,
}: {
  value: ReturnType<typeof useNewChatScreen>;
  disabled?: boolean;
  onChange: (screen: ChatScreen) => void;
}) {
  const gt = useGT();
  if (value.terminal === "hidden") return null;
  const unsupported = value.terminal === "unsupported";
  const terminal = (
    <Toggle value="terminal" disabled={unsupported}>
      {gt("Terminal")}
    </Toggle>
  );
  return (
    <ToggleGroup
      aria-label={gt("Chat screen")}
      className="pointer-events-auto shrink-0"
      disabled={disabled ?? false}
      value={[value.screen]}
      onValueChange={([next]) => {
        if (next === "chat" || next === "terminal") onChange(next);
      }}
    >
      <Toggle value="chat">{gt("Chat")}</Toggle>
      {unsupported ? (
        <Tooltip>
          <TooltipTrigger render={<span className="inline-flex" />}>{terminal}</TooltipTrigger>
          <TooltipPopup>{gt("Works with Claude Code and Codex.")}</TooltipPopup>
        </Tooltip>
      ) : (
        terminal
      )}
    </ToggleGroup>
  );
}
