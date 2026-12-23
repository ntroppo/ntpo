import { botPictureKey } from "./BotPicture";
import { botRosterGroups, ntpoBotAccent, ntpoBotMemberPicture } from "@ntpo/client-runtime/ntpoBot";
import { fleetMachineOwners } from "@ntpo/client-runtime/state/fleet";
import type { BotProfile, EnvironmentId } from "@ntpo/contracts";

import { type ReactNode, useState } from "react";
import { ChevronRightIcon, ServerIcon } from "~/components/solar";
import { useResearchLocale } from "~/research/i18n";
import { channelEnvironment } from "~/state/channels";
import { useEnvironments } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";

import { Button } from "../ui/button";
import { useSidebar } from "../ui/sidebar";
import { NtpoBotAvatar } from "./NtpoBotAvatar";
import { NtpoBotMemberRoster } from "./NtpoBotMemberRows";
import { useNtpoBotComputerReadable } from "./useNtpoBotComputerReadable";

type GroupControl = { open: boolean; toggle: () => void };
type Groups = ReturnType<typeof botRosterGroups>;

export function NtpoBotDirectory({
  environmentId,
  groups,
  label,
  children,
  query,
  manage,
  mainName,
  homeGroup,
}: {
  environmentId: EnvironmentId;
  groups: Groups;
  label: string;
  children: ReactNode;
  query: string;
  manage: boolean;
  mainName: string;
  homeGroup?: GroupControl;
}) {
  const ko = useResearchLocale() === "ko";
  const { isMobile, setOpenMobile } = useSidebar();
  const { environments } = useEnvironments();
  const entries = environments.filter(
    (env) =>
      env.environmentId === environmentId ||
      env.serverConfig?.environment.capabilities.ntpoBotProfiles === true,
  );
  const owners = fleetMachineOwners(
    entries.map((env) => ({
      environmentId: env.environmentId,
      connected: env.connection.phase === "connected",
      machineId: env.serverConfig?.environment.machineId ?? null,
      machineInstallId: env.serverConfig?.environment.machineInstallId ?? null,
    })),
    environmentId,
  );
  const machines = new Map<EnvironmentId, string>([[environmentId, label]]);
  for (const env of entries) {
    if (owners.get(env.environmentId) === env.environmentId && env.environmentId !== environmentId)
      machines.set(env.environmentId, env.label);
  }

  const needle = query.trim().toLowerCase();
  const matches = (bot: BotProfile) =>
    [bot.name, bot.purpose].some((text) => text?.toLowerCase().includes(needle));
  const main = groups.main ? matches(groups.main) : mainName.toLowerCase().includes(needle);
  const filtered = {
    members: groups.members.filter(matches),
    hidden: manage ? groups.hidden.filter(matches) : [],
    deleted: manage ? groups.deleted.filter(matches) : [],
  };
  return (
    <>
      {Array.from(machines, ([id, name]) => {
        const home = id === environmentId;
        const current = entries.filter((env) => owners.get(env.environmentId) === id);
        const duplicate = Array.from(machines.values()).filter((n) => n === name).length > 1;
        return (
          <ComputerGroup
            key={id}
            control={home ? homeGroup : undefined}
            label={duplicate ? name + " · " + id.slice(0, 8) : name}
            count={home ? groups.members.length + 1 : null}
          >
            {home && (
              <>
                {main && children}
                {!main &&
                !filtered.members.length &&
                !filtered.hidden.length &&
                !filtered.deleted.length ? (
                  <p role="status" className="px-4 py-2 text-xs text-muted-foreground">
                    {ko ? "일치하는 봇이 없어요." : "No matching bots."}
                  </p>
                ) : null}
                <NtpoBotMemberRoster
                  environmentId={environmentId}
                  groups={filtered}
                  onOpen={() => {
                    if (isMobile) setOpenMobile(false);
                  }}
                />
              </>
            )}
            {current
              .filter((env) => env.environmentId !== environmentId)
              .map((env) => (
                <div className="space-y-1 px-4 py-1" key={env.environmentId}>
                  <p className="truncate text-xs text-muted-foreground">
                    {current.length > 1 ? env.label + " · " : ""}
                    {ko ? "프로필 조회 전용" : "Profiles only"}
                  </p>
                  <RemoteProfiles
                    environmentId={env.environmentId}
                    connected={env.connection.phase === "connected"}
                    matches={matches}
                  />
                </div>
              ))}
          </ComputerGroup>
        );
      })}
    </>
  );
}

function ComputerGroup({
  control,
  label,
  count,
  children,
}: {
  label: string;
  count: number | null;
  control: GroupControl | undefined;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(count !== null);
  const open = control?.open ?? expanded;
  return (
    <div>
      <div className="px-2">
        <Button
          size="compact"
          variant="ghost-muted"
          className="w-full justify-start"
          aria-expanded={open}
          onClick={control?.toggle ?? (() => setExpanded(!open))}
        >
          <ChevronRightIcon aria-hidden className={open ? "rotate-90" : ""} />
          <ServerIcon aria-hidden />
          <span className="min-w-0 flex-1 truncate text-left text-sm font-normal text-sidebar-foreground/85">
            {label}
          </span>
          {count !== null && (
            <span className="min-w-5 px-1 text-center text-xs font-normal tabular-nums text-muted-foreground">
              {count}
            </span>
          )}
        </Button>
      </div>
      {open ? children : null}
    </div>
  );
}

function RemoteProfiles({
  environmentId,
  connected,
  matches,
}: {
  environmentId: EnvironmentId;
  connected: boolean;
  matches: (bot: BotProfile) => boolean;
}) {
  const ko = useResearchLocale() === "ko";
  const readable = useNtpoBotComputerReadable(environmentId);
  const allowed = connected && readable;
  const query = useEnvironmentQuery(
    allowed ? channelEnvironment.listBots({ environmentId, input: {} }) : null,
  );
  if (!allowed)
    return (
      <p role="status" className="text-sm">
        {ko ? "기기 연결과 접근 권한을 확인해 주세요." : "Check connection and access."}
      </p>
    );
  if (query.error)
    return (
      <div className="flex items-center gap-2 text-sm" role="alert">
        {ko ? "봇을 불러오지 못했어요." : "Could not load bots."}
        <Button variant="outline" size="compact" onClick={query.refresh}>
          {ko ? "다시 시도" : "Retry"}
        </Button>
      </div>
    );
  if (!query.data)
    return (
      <p role="status" className="text-sm">
        {ko ? "봇 확인 중…" : "Loading bots…"}
      </p>
    );
  const bots = query.data.bots.filter(
    (bot) =>
      bot.environmentId === environmentId && !bot.hidden && bot.state !== "deleted" && matches(bot),
  );

  if (!bots.length)
    return (
      <p role="status" className="text-xs text-muted-foreground">
        {ko ? "표시할 봇이 없어요." : "No matching bots."}
      </p>
    );
  return (
    <ul>
      {bots.map((bot) => (
        <li key={bot.botId} className="flex items-center gap-2 py-1.5">
          <NtpoBotAvatar
            photoKey={botPictureKey(bot.environmentId, bot.sessionThreadId)}
            emoji={bot.role === "main" ? bot.avatar : ntpoBotMemberPicture(bot)}
            accent={ntpoBotAccent(bot)}
          />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-sidebar-foreground">{bot.name}</p>
            {bot.purpose && <p className="truncate text-xs text-muted-foreground">{bot.purpose}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
