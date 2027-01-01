import { DEFAULT_SERVER_SETTINGS, type ChatScreen } from "@ntpo/contracts";
import { useGT } from "gt-react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import { Radio, RadioGroup } from "../ui/radio-group";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { searchableSetting } from "./settingsSearch";

/** Which screen new chats open in, with a small picture of each. */
export function ChatScreenSettings({ isProjectScope }: { isProjectScope: boolean }) {
  const gt = useGT();
  const { defaultChatScreen } = useScopedSettings();
  const mixed = useScopedSettingsMixed(["defaultChatScreen"]);
  const updateSettings = useUpdateScopedSettings();
  const options: ReadonlyArray<{
    readonly value: ChatScreen;
    readonly label: string;
    readonly description: string;
    readonly picture: ReactNode;
  }> = [
    {
      value: "chat",
      label: gt("Chat"),
      description: gt("See figures, tables and result files together."),
      picture: <ChatPicture />,
    },
    {
      value: "terminal",
      label: gt("Terminal"),
      description: gt("Use the Claude Code or Codex screen as it is."),
      picture: <TerminalPicture />,
    },
  ];
  return (
    <SettingsRow
      serverScoped
      settingKeys={["defaultChatScreen"]}
      id={searchableSetting("chat-screen").id}
      title={gt("Chat screen")}
      description={gt("You can also pick it for each new chat.")}
      resetAction={
        !isProjectScope && defaultChatScreen !== DEFAULT_SERVER_SETTINGS.defaultChatScreen ? (
          <SettingResetButton
            label={gt("chat screen")}
            onClick={() =>
              updateSettings({ defaultChatScreen: DEFAULT_SERVER_SETTINGS.defaultChatScreen })
            }
          />
        ) : null
      }
    >
      <RadioGroup
        aria-label={gt("Chat screen")}
        value={mixed ? null : defaultChatScreen}
        onValueChange={(value) => {
          if (value === "chat" || value === "terminal")
            updateSettings({ defaultChatScreen: value });
        }}
      >
        <div className="grid gap-3 pt-3 pb-1 sm:grid-cols-2">
          {options.map((option) => {
            const selected = !mixed && option.value === defaultChatScreen;
            return (
              <label
                key={option.value}
                className={cn(
                  "flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-lg border",
                  selected ? "border-info" : "border-border hover:border-foreground/25",
                )}
              >
                <span aria-hidden className="block h-32 overflow-hidden border-b border-border p-3">
                  {option.picture}
                </span>
                <span className="flex items-start gap-2.5 p-3">
                  <Radio value={option.value} aria-label={option.label} />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{option.label}</span>
                    <span className="block text-xs text-muted-foreground">
                      {option.description}
                    </span>
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </RadioGroup>
    </SettingsRow>
  );
}

function ChatPicture() {
  const gt = useGT();
  return (
    <span className="flex h-full flex-col gap-2 text-2xs">
      <span className="self-end rounded-lg bg-muted px-2 py-1">
        {gt("Compare the results by learning rate")}
      </span>
      <span>{gt("Loss is lowest at 0.001.")}</span>
      <span className="flex min-h-0 flex-1 items-end gap-2">
        {["h-full", "h-1/3", "h-1/2", "h-4/5"].map((height) => (
          <span
            key={height}
            className={cn(
              "w-6 rounded-t-sm",
              height,
              height === "h-1/3" ? "bg-info" : "bg-muted-foreground/25",
            )}
          />
        ))}
      </span>
    </span>
  );
}

function TerminalPicture() {
  const gt = useGT();
  return (
    <span className="flex h-full flex-col gap-0.5 font-mono text-2xs leading-relaxed">
      <span>✻ Claude Code</span>
      <span className="text-muted-foreground">~/projects/server</span>
      <span>&gt; {gt("Compare the results by learning rate")}</span>
      <span className="text-muted-foreground">● Read(results.csv)</span>
      <span>&gt; ▮</span>
    </span>
  );
}
