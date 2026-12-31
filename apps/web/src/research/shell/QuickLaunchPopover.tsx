import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@ntpo/contracts";
import { useNavigate, useParams } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { ProviderLogo } from "~/components/chat/ProviderLogo";
import { useDeviceTerminalTabs } from "~/components/fleet/deviceTerminalTabs";
import { agentKeywords, serverChatLabel, useConnectedAgents } from "~/components/quickChatAgents";
import {
  FileTextIcon,
  LinkIcon,
  PlusIcon,
  ServerIcon,
  SettingsIcon,
  TerminalIcon,
} from "~/components/solar";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useOpenServerChat } from "~/hooks/useOpenServerChat";
import { cn } from "~/lib/utils";
import { useResearchLocale } from "~/research/i18n";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { fleetEnvironmentsAtom } from "~/state/fleet";

interface LaunchRow {
  readonly key: string;
  readonly text: string;
  readonly label?: string;
  readonly icon: ReactNode;
  readonly disabled?: boolean;
  readonly run: () => void;
}

export function QuickLaunchPopover({ onNewChat }: { readonly onNewChat: () => void }) {
  const ko = useResearchLocale() === "ko";
  const navigate = useNavigate();
  const params = useParams({ strict: false });
  const primaryId = usePrimaryEnvironmentId();
  const servers = useAtomValue(fleetEnvironmentsAtom);
  const terminals = useDeviceTerminalTabs();
  const { openServerChat, opening } = useOpenServerChat();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [chosenId, setChosenId] = useState<EnvironmentId | null>(null);

  const needle = query.trim().toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(needle);
  const byId = (id: unknown) => servers.find((server) => server.environmentId === id);
  const typedServer =
    needle.length > 1 ? servers.find((server) => matches(server.label)) : undefined;
  const server =
    typedServer ??
    byId(chosenId) ??
    byId(params.environmentId) ??
    byId(primaryId) ??
    servers[0] ??
    null;
  const agents = useConnectedAgents(server?.environmentId ?? null);

  const change = (next: boolean) => {
    setOpen(next);
    if (!next) setQuery("");
  };
  const leaveTo = (go: () => void) => () => {
    change(false);
    go();
  };

  const agentSettings = () =>
    void (server
      ? navigate({ to: "/settings/providers", search: { machine: server.environmentId } })
      : navigate({ to: "/settings/connections" }));
  const openTerminal = () => {
    const alias = server?.sshAliases[0];
    if (server && alias && terminals && window.desktopBridge?.openDeviceTerminal)
      terminals.open({
        target: { alias, mode: "shell" },
        title: `${server.label} · ${ko ? "터미널" : "Terminal"}`,
      });
    else void navigate({ to: "/fleet" });
  };

  const newChat = ko ? "새 대화" : "New chat";
  const connect = !server
    ? ko
      ? "서버 연결"
      : "Connect a server"
    : agents?.length === 0
      ? ko
        ? "에이전트 연결"
        : "Connect an agent"
      : null;
  const rows: LaunchRow[] = [];
  if (matches(newChat))
    rows.push({ key: "new", text: newChat, icon: <PlusIcon aria-hidden />, run: onNewChat });
  if (server)
    for (const agent of agents ?? []) {
      if (!matches(`${agentKeywords(agent)} ${server.label}`)) continue;
      rows.push({
        key: agent.driver,
        text: agent.name,
        label: serverChatLabel(server.label, agent.name, ko),
        icon: <ProviderLogo driver={agent.driver} className="size-4" />,
        disabled: opening,
        run: () =>
          void openServerChat({ environmentId: server.environmentId, driver: agent.driver }),
      });
    }
  if (connect && (matches(connect) || typedServer))
    rows.push({
      key: "connect",
      text: connect,
      icon: <LinkIcon aria-hidden />,
      run: agentSettings,
    });

  const shortcuts = [
    { label: ko ? "터미널 열기" : "Open terminal", Icon: TerminalIcon, run: openTerminal },
    {
      label: ko ? "보고서 목록" : "Reports",
      Icon: FileTextIcon,
      run: () => void navigate({ to: "/review", search: { intent: "list" } }),
    },
    {
      label: ko ? "서버 현황" : "Servers",
      Icon: ServerIcon,
      run: () => void navigate({ to: "/fleet" }),
    },
    {
      label: ko ? "연결 설정" : "Connection settings",
      Icon: SettingsIcon,
      run: () => void navigate({ to: "/settings/connections" }),
    },
  ];

  const triggerLabel = ko ? "새로 열기" : "Open new";
  return (
    <Popover open={open} onOpenChange={change}>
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
      <PopoverPopup align="end" padding="none" className="w-60 max-w-[92vw]">
        <div className="border-b border-border/60 px-1 py-1 text-sm">
          <Input
            type="search"
            unstyled
            size="sm"
            aria-label={ko ? "서버와 에이전트 검색" : "Search servers and agents"}
            placeholder={ko ? "서버, 에이전트 검색…" : "Search servers, agents…"}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              const first = rows.find((row) => !row.disabled);
              if (first) leaveTo(first.run)();
            }}
          />
        </div>
        <div className="flex items-center gap-1 border-b border-border/60 px-1.5 py-1">
          {shortcuts.map(({ label, Icon, run }) => (
            <Button
              key={label}
              type="button"
              size="icon-sm"
              variant="ghost-muted"
              className="last:ml-auto"
              aria-label={label}
              title={label}
              onClick={leaveTo(run)}
            >
              <Icon aria-hidden />
            </Button>
          ))}
        </div>
        {servers.length > 1 && (
          <div
            role="group"
            aria-label={ko ? "대상 서버 선택" : "Target server"}
            className="flex items-center gap-1 overflow-x-auto px-2 pt-2 [scrollbar-width:none]"
          >
            {servers.map((option) => {
              const selected = server?.environmentId === option.environmentId;
              return (
                <button
                  key={option.environmentId}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setChosenId(option.environmentId);
                    setQuery("");
                  }}
                  className={cn(
                    "inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2 py-0.5 text-2xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    selected
                      ? "border-foreground/25 bg-accent font-medium text-foreground"
                      : "border-border/70 text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                  )}
                >
                  <span aria-hidden className="size-1.5 rounded-full bg-success" />
                  <span className="max-w-28 truncate">{option.label}</span>
                </button>
              );
            })}
          </div>
        )}
        <div className="p-1">
          {rows.map((row) => (
            <LaunchItem key={row.key} row={{ ...row, run: leaveTo(row.run) }} />
          ))}
          {rows.length === 0 && (
            <p className="px-2 py-2 text-detail text-muted-foreground">
              {ko ? "일치하는 항목이 없어요." : "No matches."}
            </p>
          )}
        </div>
        <div className="border-t border-border/60 p-1">
          <LaunchItem
            row={{
              key: "settings",
              text: ko ? "에이전트 설정…" : "Agent settings…",
              icon: <SettingsIcon aria-hidden />,
              run: leaveTo(agentSettings),
            }}
          />
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function LaunchItem({ row }: { readonly row: LaunchRow }) {
  return (
    <button
      type="button"
      aria-label={row.label}
      disabled={row.disabled}
      onClick={row.run}
      className="flex h-7.5 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left text-sm text-foreground transition-colors outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0"
    >
      {row.icon}
      <span className="truncate">{row.text}</span>
    </button>
  );
}
