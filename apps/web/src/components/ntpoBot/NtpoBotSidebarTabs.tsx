import { useGT } from "gt-react";
import { NtpoBotPackageImportButton } from "./NtpoBotPackageActions";
import { NtpoBotTemplatePicker } from "./NtpoBotTemplatePicker";
import { useNtpoBotTemplateSupport } from "./useNtpoBotTemplateSupport";
import { Atom } from "effect/reactivity";
import { useAtomValue } from "@effect/atom-react";
import {
  botManageFailure,
  dismissCreatedBot,
  dismissNewBot,
  forgetNewBotIntentsOf,
  retryNewBot,
  settleListedNewBots,
  startNewBot,
  type CreateNewBot,
  type OpenIfStillHere,
} from "@ntpo/client-runtime/ntpoBot";
import { squashAtomCommandFailure } from "@ntpo/client-runtime/state/runtime";
import type { BotProfile, EnvironmentId } from "@ntpo/contracts";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { LayersIcon, PlusIcon, SearchIcon, SlidersHorizontalIcon, XIcon } from "~/components/solar";
import { useEnvironment } from "~/state/environments";
import { useResearchLocale } from "~/research/i18n";
import { randomUUID } from "~/lib/utils";
import { channelEnvironment } from "~/state/channels";
import { useAtomCommand } from "~/state/use-atom-command";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { SidebarGroup, SidebarMenuButton, useSidebar, useSidebarVisibility } from "../ui/sidebar";
import { SidebarTool } from "../sidebar/SidebarTool";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { NtpoBotNeedsYou } from "./NtpoBotNeedsYou";
import { CompactBotList } from "./NtpoBotSidebarLabel";
import { NtpoBotSidebarRow } from "./NtpoBotSidebarRow";
import { NtpoBotChildRows } from "./NtpoBotChildRows";
import { ntpoBotGovernedAtom } from "./ntpoBotGoverned";
import { NtpoBotDirectory } from "./NtpoBotDirectory";
import { NtpoBotNewBotStatus } from "./NtpoBotNewBotStatus";
import { openNewBotChat } from "./ntpoBotNewBotOpen";
import { navigationBlocked } from "~/lib/navigationHolds";
import { useBotRoster } from "./useBotRoster";
import { useNtpoBotHome } from "./useNtpoBotHome";
import { useNtpoBotEnabled } from "./useNtpoBotSession";
import { useNewBotSlot } from "./useNewBotSlot";

const ungoverned = Atom.make(false);
export function NtpoBotSidebarTabs({ inline = false }: { inline?: boolean }) {
  const gt = useGT();
  useNtpoBotHome();
  const { enabled, environment } = useNtpoBotEnabled();

  const ko = useResearchLocale() === "ko";
  const [closedComputer, closeComputer] = useState<EnvironmentId | null>(null);

  const [query, setQuery] = useState<string | null>(null);
  const [manage, setManage] = useState(false);
  const searchRef = useRef<HTMLButtonElement>(null);
  const restoreSearchFocusRef = useRef(false);
  // oxlint-disable-next-line ntpo/react-effect-budget -- Return focus to the search trigger after the inline search header unmounts.
  useEffect(() => {
    if (query !== null || !restoreSearchFocusRef.current) return;
    restoreSearchFocusRef.current = false;
    searchRef.current?.focus();
  }, [query]);
  const closeSearch = (restoreFocus: boolean) => {
    restoreSearchFocusRef.current = restoreFocus;
    setQuery(null);
  };
  const {
    bots,
    botsError,
    retryBots,
    roster,
    groups,
    rows,
    environmentId,
    refresh,
    slackEnabled,
    supportsMembers,
  } = useBotRoster();
  const mainName = roster[0]?.profile?.name ?? "ntpo bot";
  const governed = useAtomValue(environmentId ? ntpoBotGovernedAtom(environmentId) : ungoverned);
  if (!enabled) return null;

  const title = ko ? "봇" : gt("Bots");
  const search = ko ? "봇 검색" : gt("Search bots");
  const toolbar = (
    <>
      <h2 className="flex min-h-7 items-center px-2 text-sm font-medium text-sidebar-muted-foreground">
        {title}
      </h2>
      <div className="flex-1" />
      {supportsMembers && (
        <div className="flex items-center gap-0.5 pointer-fine:opacity-0 group-hover/tools:opacity-100 group-focus-within/tools:opacity-100 has-[[aria-expanded=true]]:opacity-100">
          <SidebarTool
            ref={searchRef}
            label={search}
            aria-expanded={query !== null}
            onClick={() => {
              closeComputer(null);
              setQuery(query === null ? "" : null);
            }}
          >
            <SearchIcon />
          </SidebarTool>
          <SidebarTool
            label={ko ? "봇 관리" : gt("Bot tools")}
            aria-expanded={manage}
            onClick={() => {
              closeComputer(null);
              setManage(!manage);
            }}
          >
            <SlidersHorizontalIcon />
          </SidebarTool>
        </div>
      )}
    </>
  );
  const main = (
    <>
      <NtpoBotSidebarRow
        name={mainName}
        slackEnabled={slackEnabled}
        main={roster[0]?.profile ?? null}
      />
      {environmentId && !governed && !query?.trim() && (
        <NtpoBotChildRows environmentId={environmentId} rows={rows} refresh={refresh} />
      )}
    </>
  );
  return (
    <section
      aria-label={title}
      className={
        inline
          ? "min-w-0 pb-2"
          : "flex max-h-[min(40dvh,24rem)] [@media(max-height:46rem)]:max-h-[min(36dvh,14.5rem)] min-h-0 flex-col border-b border-sidebar-border/60"
      }
    >
      {query !== null ? (
        <div className="flex shrink-0 items-center px-2 py-1">
          <InputGroup className="h-7">
            <InputGroupAddon align="inline-start">
              <SearchIcon aria-hidden className="size-3.5 text-muted-foreground" />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              size="compact"
              aria-label={search}
              placeholder={search}
              value={query}
              autoFocus
              onChange={(e) => setQuery(e.target.value)}
              onBlur={() => {
                if (query.trim().length === 0) closeSearch(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  closeSearch(true);
                }
              }}
            />
            <InputGroupAddon align="inline-end">
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={ko ? "봇 검색 닫기" : gt("Close bot search")}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => closeSearch(true)}
              >
                <XIcon aria-hidden className="size-3.5" />
              </Button>
            </InputGroupAddon>
          </InputGroup>
        </div>
      ) : (
        <div className="group/tools flex shrink-0 flex-wrap items-center gap-0.5 px-2 py-1">
          {toolbar}
          {environmentId && supportsMembers ? (
            <NewBotButton
              environmentId={environmentId}
              bots={bots}
              botsError={botsError}
              retryBots={retryBots}
              expanded={closedComputer !== environmentId}
              expand={() => {
                closeComputer(null);
                setQuery(null);
              }}
            />
          ) : null}
        </div>
      )}
      <div className={inline ? undefined : "min-h-0 overflow-y-auto overscroll-contain pb-1"}>
        {environmentId && (
          <NtpoBotNeedsYou
            key={environmentId}
            environmentId={environmentId}
            bots={bots ?? []}
            visible
          />
        )}
        <CompactBotList value={!manage && query === null}>
          {environmentId && supportsMembers ? (
            <>
              {manage && <BotTools environmentId={environmentId} loaded={bots !== undefined} />}
              <NtpoBotDirectory
                key={environmentId}
                environmentId={environmentId}
                label={environment?.label ?? environmentId}
                groups={groups}
                mainName={mainName}
                homeGroup={{
                  open: closedComputer !== environmentId,
                  toggle: () =>
                    closeComputer(closedComputer === environmentId ? null : environmentId),
                }}
                query={query ?? ""}
                manage={manage}
              >
                {main}
              </NtpoBotDirectory>
            </>
          ) : (
            <>
              {main}
              <NewBotComingSoon />
            </>
          )}
        </CompactBotList>
      </div>
    </section>
  );
}

function NewBotButton({
  environmentId,
  bots,
  botsError,
  retryBots,
  expanded,
  expand,
}: {
  environmentId: EnvironmentId;
  /** The roster's last good read, deleted bots included; a created bot's row waits for it. */
  bots: ReadonlyArray<BotProfile> | undefined;
  botsError: string | null;
  retryBots: () => void;
  expanded: boolean;
  expand: () => void;
}) {
  const gt = useGT();
  const ko = useResearchLocale() === "ko";
  const canCreate = useAtomValue(channelEnvironment.createBot.permissionAtom(environmentId));
  const send = useAtomCommand(channelEnvironment.createBot, { reportFailure: false });
  const [setup, setSetup] = useState(false);
  const canChoose =
    useEnvironment(environmentId)?.serverConfig?.environment.capabilities.ntpoBotProject === true;
  const { operation, created } = useNewBotSlot(environmentId);
  const visible = useSidebarVisibility() && expanded;
  const { setOpenMobile } = useSidebar();
  const router = useRouter();
  // This roster as it is now: mounted, showing, and its environment. A create's answer reads it
  // then; the open belongs to the roster that was clicked.
  const mount = useRef({ mounted: true, visible, environmentId });
  // oxlint-disable-next-line ntpo/react-effect-budget -- A create answers later; it must read this roster's committed state.
  useLayoutEffect(() => {
    mount.current = { mounted: true, visible, environmentId };
  }, [visible, environmentId]);
  // oxlint-disable-next-line ntpo/react-effect-budget -- An unmounted roster (for example, a closed narrow sheet) opens nothing when its create answers.
  useEffect(() => {
    const owner = mount;
    return () => {
      owner.current = { ...owner.current, mounted: false };
      forgetNewBotIntentsOf(owner);
    };
  }, []);
  const create: CreateNewBot = async (name, clientRequestId) => {
    const result = await send({
      environmentId,
      input: { clientRequestId, name, avatar: null, purpose: "", defaultModelSelection: null },
    });
    return result._tag === "Success"
      ? result.value.bot
      : botManageFailure(squashAtomCommandFailure(result));
  };
  // The chat opens only if, when the create answers, this roster is still mounted and showing the
  // environment the create went to, the page is the one clicked from, and no bot menu and nothing
  // modal is open. The narrow sheet closes only after that check.
  const openIfStillHere = (): OpenIfStillHere => {
    const clickedAt = router.state.location.href;
    return (bot, sentTo) => {
      const now = mount.current;
      if (!now.mounted || !now.visible || now.environmentId !== sentTo) return;
      if (router.state.location.href !== clickedAt || navigationBlocked()) return;
      setOpenMobile(false);
      openNewBotChat(router, bot);
    };
  };
  const listedIds = new Set((bots ?? []).map((bot) => bot.botId));
  const settle = () => settleListedNewBots(environmentId, listedIds);
  return (
    <>
      <SidebarTool
        label={ko ? "새 봇" : gt("New bot")}

        disabled={!canCreate || bots === undefined}
        // While a create runs or waits to be retried, New bot stays focusable and does nothing.
        aria-disabled={operation !== null || undefined}
        onClick={() => {
          if (bots === undefined || operation !== null) return;
          expand();
          settle();
          if (canChoose) {
            setSetup(true);
            return;
          }
          startNewBot(environmentId, bots, create, openIfStillHere(), mount, randomUUID);
        }}
      >
        <PlusIcon />
      </SidebarTool>
      {setup && (
        <NtpoBotTemplatePicker
          plain
          environmentId={environmentId}
          close={() => setSetup(false)}
          onCreated={() => setOpenMobile(false)}
        />
      )}
      <div className="basis-full empty:hidden">
        {botsError !== null ? (
          <div className="mb-1 flex items-center gap-2 px-2 py-1">
            <p role="alert" className="min-w-0 flex-1 text-xs text-destructive-foreground">
              {gt("Couldn't load bots: {error}", { error: botsError })}
            </p>
            <Button
              size="xs"
              variant="outline"
              aria-label={gt("Retry loading bots")}
              onClick={retryBots}
            >
              {gt("Retry")}
            </Button>
          </div>
        ) : null}
        <NtpoBotNewBotStatus
          operation={operation}
          created={created.filter((bot) => !listedIds.has(bot.botId))}
          onRetry={() => {
            settle();
            retryNewBot(environmentId, create, openIfStillHere(), mount);
          }}
          onDismiss={() => dismissNewBot(environmentId)}
          onDismissCreated={(bot) => dismissCreatedBot(environmentId, bot.botId)}
        />
      </div>
    </>
  );
}
function BotTools({ environmentId, loaded }: { environmentId: EnvironmentId; loaded: boolean }) {
  const gt = useGT();
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const supportsTemplates = useNtpoBotTemplateSupport(environmentId);
  const canCreate = useAtomValue(channelEnvironment.createBot.permissionAtom(environmentId));
  return (
    <SidebarGroup>
      <div className="mx-1 flex flex-col gap-0.5">
        {supportsTemplates && (
          <SidebarMenuButton
            size="sm"
            type="button"
            disabled={!canCreate || !loaded}
            onClick={() => setTemplatesOpen(true)}
          >
            <LayersIcon aria-hidden />
            <span>{gt("From a template")}</span>
          </SidebarMenuButton>
        )}
        <NtpoBotPackageImportButton key={environmentId} environmentId={environmentId} />
      </div>
      {supportsTemplates && templatesOpen && (
        <NtpoBotTemplatePicker
          environmentId={environmentId}
          close={() => setTemplatesOpen(false)}
        />
      )}
    </SidebarGroup>
  );
}

/** Servers without member bots keep the disabled button and its note. */
function NewBotComingSoon() {
  const gt = useGT();
  return (
    <SidebarGroup>
      <Tooltip>
        <TooltipTrigger render={<span className="block" tabIndex={0} />}>
          <Button variant="outline" size="sm-multiline" disabled className="w-full">
            <span className="flex min-w-0 flex-wrap items-center justify-center gap-1">
              <PlusIcon />
              {gt("New bot")}
              <Badge variant="secondary" size="sm">
                {gt("Coming soon")}
              </Badge>
            </span>
          </Button>
        </TooltipTrigger>
        <TooltipPopup>{gt("Creating more bots is coming soon.")}</TooltipPopup>
      </Tooltip>
    </SidebarGroup>
  );
}
