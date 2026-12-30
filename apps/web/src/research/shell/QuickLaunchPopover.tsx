import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@ntpo/contracts";
import { useNavigate, useParams } from "@tanstack/react-router";
import { useState } from "react";
import { ProviderLogo } from "~/components/chat/ProviderLogo";
import { agentKeywords, useConnectedAgents } from "~/components/quickChatAgents";
import { useDeviceTerminalTabs } from "~/components/fleet/deviceTerminalTabs";
import {
  ChevronRightIcon,
  CompassIcon,
  FileTextIcon,
  MessageSquareIcon,
  PlusIcon,
  ServerIcon,
  SettingsIcon,
  TerminalIcon,
} from "~/components/solar";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useOpenServerChat, type QuickChatDriver } from "~/hooks/useOpenServerChat";
import { cn } from "~/lib/utils";
import { useResearchLocale } from "~/research/i18n";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { fleetEnvironmentsAtom } from "~/state/fleet";

export interface QuickLaunchTarget {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly sshAliases: ReadonlyArray<string>;
}

export function QuickLaunchPopover() {
  const ko = useResearchLocale() === "ko";
  const navigate = useNavigate();
  const params = useParams({ strict: false });
  const primaryId = usePrimaryEnvironmentId();
  const fleetEnvironments = useAtomValue(fleetEnvironmentsAtom);
  const terminals = useDeviceTerminalTabs();
  const { openServerChat, opening } = useOpenServerChat();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [chosenEnvId, setChosenEnvId] = useState<EnvironmentId | null>(null);

  const servers: QuickLaunchTarget[] = fleetEnvironments.map((env) => ({
    environmentId: env.environmentId,
    label: env.label,
    sshAliases: env.sshAliases,
  }));

  const routeEnvId =
    typeof params.environmentId === "string" ? (params.environmentId as EnvironmentId) : null;
  const activeServer =
    servers.find((s) => s.environmentId === chosenEnvId) ??
    servers.find((s) => s.environmentId === routeEnvId) ??
    servers.find((s) => s.environmentId === primaryId) ??
    servers[0] ??
    null;

  const needle = query.trim().toLowerCase();
  const matches = (text: string) => needle.length === 0 || text.toLowerCase().includes(needle);
  const agents = useConnectedAgents(activeServer?.environmentId ?? null);
  const matchingAgents = (agents ?? []).filter((agent) =>
    matches(`${agentKeywords(agent)} ${activeServer?.label ?? ""}`),
  );
  const connectLabel = !activeServer
    ? ko
      ? "서버 연결"
      : "Connect a server"
    : agents?.length === 0
      ? ko
        ? "에이전트 연결"
        : "Connect an agent"
      : null;
  const showConnect = connectLabel !== null && matches(connectLabel);
  const showStudy = matches(ko ? "새 연구 설계 research study" : "new study design research");
  const showSettings = matches(
    ko ? "에이전트 연결 설정 settings agents" : "agent connection settings",
  );

  const connect = () => {
    setOpen(false);
    setQuery("");
    if (activeServer)
      void navigate({
        to: "/settings/providers",
        search: { machine: activeServer.environmentId },
      });
    else void navigate({ to: "/settings/connections" });
  };

  const startAgentChat = (driver: QuickChatDriver) => {
    if (!activeServer) return;
    setOpen(false);
    setQuery("");
    void openServerChat({ environmentId: activeServer.environmentId, driver });
  };

  const openTerminalOrFleet = () => {
    setOpen(false);
    setQuery("");
    const alias = activeServer?.sshAliases[0];
    if (alias && terminals && window.desktopBridge?.openDeviceTerminal) {
      terminals.open({
        target: { alias, mode: "shell" },
        title: `${activeServer.label} · ${ko ? "터미널" : "Terminal"}`,
      });
      return;
    }
    void navigate({ to: "/fleet" });
  };

  const triggerLabel = ko ? "빠른 실행" : "Quick launch";

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost-muted"
                  aria-label={triggerLabel}
                />
              }
            >
              <PlusIcon aria-hidden />
            </PopoverTrigger>
          }
        />
        <TooltipPopup>{triggerLabel}</TooltipPopup>
      </Tooltip>
      <PopoverPopup align="end" className="w-80 max-w-[92vw]">
        <div className="space-y-2">
          <Input
            type="search"
            size="sm"
            aria-label={ko ? "빠른 실행 검색" : "Search quick launch"}
            placeholder={ko ? "서버, 에이전트, 작업 검색…" : "Search servers, agents, actions…"}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />

          <div className="flex items-center gap-1 border-b border-border/60 pb-2">
            <Button
              type="button"
              size="icon-sm"
              variant="ghost-muted"
              aria-label={ko ? "터미널 열기" : "Open terminal"}
              onClick={openTerminalOrFleet}
            >
              <TerminalIcon aria-hidden className="size-4" />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="secondary"
              aria-label={ko ? "에이전트 대화" : "Agent chat"}
              disabled={opening || (activeServer !== null && agents === null)}
              onClick={() => (agents?.[0] ? startAgentChat(agents[0].driver) : connect())}
            >
              <MessageSquareIcon aria-hidden className="size-4" />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost-muted"
              aria-label={ko ? "보고서 목록" : "Reports"}
              onClick={() => {
                setOpen(false);
                void navigate({ to: "/review", search: { intent: "list" } });
              }}
            >
              <FileTextIcon aria-hidden className="size-4" />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost-muted"
              aria-label={ko ? "기기 현황" : "Devices"}
              onClick={() => {
                setOpen(false);
                void navigate({ to: "/fleet" });
              }}
            >
              <ServerIcon aria-hidden className="size-4" />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost-muted"
              className="ml-auto"
              aria-label={ko ? "연결 설정" : "Connection settings"}
              onClick={() => {
                setOpen(false);
                void navigate({ to: "/settings/connections" });
              }}
            >
              <SettingsIcon aria-hidden className="size-4" />
            </Button>
          </div>

          {servers.length > 0 && (
            <div
              role="group"
              aria-label={ko ? "대상 서버 선택" : "Target server"}
              className="flex items-center gap-1 overflow-x-auto pb-1 [scrollbar-width:none]"
            >
              {servers.map((server) => {
                const selected = activeServer?.environmentId === server.environmentId;
                return (
                  <button
                    key={server.environmentId}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setChosenEnvId(server.environmentId)}
                    className={cn(
                      "inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-2xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                      selected
                        ? "border-foreground/25 bg-accent text-foreground"
                        : "border-border/70 bg-transparent text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                    )}
                  >
                    <span aria-hidden className="size-1.5 rounded-full bg-success" />
                    <span className="max-w-28 truncate">{server.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="space-y-0.5">
            {matchingAgents.map((agent) => {
              return (
                <button
                  key={agent.driver}
                  type="button"
                  disabled={opening}
                  onClick={() => startAgentChat(agent.driver)}
                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-60"
                >
                  <ProviderLogo driver={agent.driver} className="size-5" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-foreground">{agent.name}</span>
                    <span className="block truncate text-2xs text-muted-foreground">
                      {ko
                        ? `${activeServer?.label}에서 대화 시작`
                        : `Start chat on ${activeServer?.label}`}
                    </span>
                  </span>
                  <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                </button>
              );
            })}

            {showConnect && (
              <button
                type="button"
                onClick={connect}
                className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <PlusIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 text-sm text-foreground">{connectLabel}</span>
                <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </button>
            )}

            {showStudy && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  void navigate({ to: "/" });
                }}
                className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <CompassIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 text-sm text-foreground">
                  {ko ? "새 연구 설계" : "New study design"}
                </span>
                <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </button>
            )}

            {showSettings && (
              <div className="border-t border-border/60 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    void navigate({ to: "/settings/connections" });
                  }}
                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <SettingsIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 text-sm text-foreground">
                    {ko ? "에이전트 · 연결 설정…" : "Agent & connection settings…"}
                  </span>
                </button>
              </div>
            )}

            {matchingAgents.length === 0 && !showConnect && !showStudy && !showSettings && (
              <p className="px-2.5 py-3 text-center text-detail text-muted-foreground">
                {ko ? "일치하는 항목이 없어요." : "No matching actions."}
              </p>
            )}
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
