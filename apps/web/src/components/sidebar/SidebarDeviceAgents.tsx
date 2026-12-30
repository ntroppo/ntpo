import type { EnvironmentId } from "@ntpo/contracts";

import type { QuickChatDriver } from "~/hooks/useOpenServerChat";
import { ProviderLogo } from "../chat/ProviderLogo";
import { serverChatLabel, useConnectedAgents } from "../quickChatAgents";
import { EllipsisIcon } from "../solar";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { SidebarTool } from "./SidebarTool";

/** More buttons than this push the device's name out of a narrow sidebar. */
const DIRECT_AGENTS = 3;

export function SidebarDeviceAgents({
  environmentId,
  name,
  disabled,
  ko,
  onChat,
}: {
  readonly environmentId: EnvironmentId;
  readonly name: string;
  readonly disabled: boolean;
  readonly ko: boolean;
  readonly onChat: (driver: QuickChatDriver) => void;
}) {
  const agents = useConnectedAgents(environmentId) ?? [];
  const more = agents.slice(DIRECT_AGENTS);
  return (
    <>
      {agents.slice(0, DIRECT_AGENTS).map((agent) => (
        <SidebarTool
          key={agent.driver}
          label={serverChatLabel(name, agent.name, ko)}
          disabled={disabled}
          onClick={() => onChat(agent.driver)}
        >
          <ProviderLogo driver={agent.driver} className="size-3.5" />
        </SidebarTool>
      ))}
      {more.length > 0 ? (
        <Menu>
          <MenuTrigger
            render={
              <Button
                variant="ghost-muted"
                size="icon-xs"
                disabled={disabled}
                aria-label={ko ? `${name} 다른 에이전트` : `More agents on ${name}`}
              />
            }
          >
            <EllipsisIcon aria-hidden />
          </MenuTrigger>
          <MenuPopup align="end">
            {more.map((agent) => (
              <MenuItem key={agent.driver} onClick={() => onChat(agent.driver)}>
                <ProviderLogo driver={agent.driver} className="size-3.5" />
                {ko ? `${agent.name} 대화` : `${agent.name} chat`}
              </MenuItem>
            ))}
          </MenuPopup>
        </Menu>
      ) : null}
    </>
  );
}
