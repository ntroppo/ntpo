import { botPictureKey } from "./BotPicture";
import { rowMenu, copyAction } from "~/workspaceContextMenu";
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import {
  botManageFailure,
  ntpoBotMemberPicture,
  ntpoBotAccent,
  ntpoBotPreviewText,
} from "@ntpo/client-runtime/ntpoBot";
import { squashAtomCommandFailure } from "@ntpo/client-runtime/state/runtime";
import type { BotProfile, EnvironmentId } from "@ntpo/contracts";
import { Link, useParams } from "@tanstack/react-router";
import { Atom } from "effect/reactivity";
import { useContext, useState } from "react";

import { useResearchLocale } from "~/research/i18n";
import { EllipsisIcon } from "~/components/solar";
import { channelEnvironment } from "~/state/channels";
import { useEnvironment } from "~/state/environments";
import { useAtomCommand } from "~/state/use-atom-command";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { botPreviewTooltip, CompactBotList, NtpoBotSidebarLabel } from "./NtpoBotSidebarLabel";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { SidebarGroup, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";
import { NtpoBotSessionAvatar } from "./NtpoBotAvatar";
import { NtpoBotEditBotDialog } from "./NtpoBotEditBotDialog";
import { useNtpoBotPackageExport } from "./NtpoBotPackageActions";
import { NtpoBotProfileDialog } from "./NtpoBotProfileDialog";
import { HoldsNavigation } from "~/lib/navigationHolds";
import { useBotManage } from "./useBotManage";
import { useNtpoBotMemberStatus } from "./useNtpoBotMemberStatus";
import { NtpoBotRowSignals, NtpoBotWaitingMark } from "./NtpoBotRowSignals";
import { NtpoBotTemplateRetry } from "./NtpoBotTemplateRetry";
import { ntpoBotGovernedAtom } from "./ntpoBotGoverned";

const NO_PERMISSION = Atom.make(false);

function BotMenuTrigger({ label }: { label: string }) {
  return (
    <span className="absolute top-1 right-1 flex pointer-fine:opacity-0 group-hover/menu-item:opacity-100 group-focus-within/menu-item:opacity-100 has-data-popup-open:opacity-100">
      <MenuTrigger render={<Button size="icon-xs" variant="ghost-muted" aria-label={label} />}>
        <EllipsisIcon />
      </MenuTrigger>
    </span>
  );
}

/** Member bots under the main bot: shown ones, then Hidden bots and Deleted bots. */
export function NtpoBotMemberRoster({
  environmentId,
  groups,
  onOpen,
}: {
  readonly onOpen?: (() => void) | undefined;
  readonly environmentId: EnvironmentId;
  readonly groups: {
    readonly members: ReadonlyArray<BotProfile>;
    readonly hidden: ReadonlyArray<BotProfile>;
    readonly deleted: ReadonlyArray<BotProfile>;
  };
}) {
  const ko = useResearchLocale() === "ko";
  const manage = useBotManage(environmentId);
  const canEdit = useAtomValue(
    manage.canManage ? channelEnvironment.updateBot.permissionAtom(environmentId) : NO_PERMISSION,
  );
  const sharing = useNtpoBotPackageExport(environmentId);
  const [editing, setEditing] = useState<BotProfile | null>(null);
  const [deleting, setDeleting] = useState<BotProfile | null>(null);
  const [hiddenOpen, setHiddenOpen] = useState(false);
  // One read for the whole list: every row follows the environment's governance by Home.
  const governed = useAtomValue(ntpoBotGovernedAtom(environmentId));
  const actions = {
    onOpen,
    governed,
    canManage: manage.canManage,
    canEdit,
    onEdit: setEditing,
    onExport: sharing.open,
    onHide: (bot: BotProfile, hidden: boolean) => void manage.hide(bot, hidden),
    onDelete: setDeleting,
  };
  return (
    <>
      {groups.members.length > 0 ? (
        <SidebarGroup className="-mt-1">
          <SidebarMenu>
            {groups.members.map((bot) => (
              <NtpoBotMemberRow key={bot.botId} bot={bot} {...actions} />
            ))}
          </SidebarMenu>
        </SidebarGroup>
      ) : null}
      {groups.hidden.length > 0 ? (
        <SidebarGroup>
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={hiddenOpen}
            onClick={() => setHiddenOpen((open) => !open)}
          >
            {ko ? "숨긴 봇" : "Hidden bots"} ({groups.hidden.length})
          </Button>
          {hiddenOpen ? (
            <SidebarMenu>
              {groups.hidden.map((bot) => (
                <NtpoBotMemberRow key={bot.botId} bot={bot} {...actions} />
              ))}
            </SidebarMenu>
          ) : null}
        </SidebarGroup>
      ) : null}
      {groups.deleted.length > 0 ? (
        <SidebarGroup aria-label={ko ? "삭제한 봇" : "Deleted bots"}>
          <p className="px-2 py-1 text-xs text-sidebar-muted-foreground">
            {ko ? "삭제한 봇" : "Deleted bots"}
          </p>
          <ul>
            {groups.deleted.map((bot) => (
              <li key={bot.botId} className="flex items-center gap-2 px-2 py-1 text-sm">
                <span className="min-w-0 flex-1 truncate text-sidebar-muted-foreground">
                  {bot.name}
                </span>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={!manage.canManage}
                  aria-label={ko ? bot.name + " 복원" : `Restore ${bot.name}`}
                  onClick={() => void manage.restore(bot)}
                >
                  {ko ? "복원" : "Restore"}
                </Button>
              </li>
            ))}
          </ul>
        </SidebarGroup>
      ) : null}
      {sharing.dialog}
      {editing !== null ? (
        <NtpoBotEditBotDialog bot={editing} canSubmit={canEdit} onClose={() => setEditing(null)} />
      ) : null}
      <AlertDialog open={deleting !== null} onOpenChange={(open) => open || setDeleting(null)}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {ko ? deleting?.name + " 봇을 삭제할까요?" : `Delete ${deleting?.name}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {ko
                ? "대화는 보관되며 나중에 복원할 수 있어요."
                : "Its conversation is archived; you can restore it."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" />}>
              {ko ? "취소" : "Cancel"}
            </AlertDialogClose>
            <Button
              variant="destructive"
              onClick={() => {
                const bot = deleting;
                setDeleting(null);
                if (bot !== null) void manage.remove(bot);
              }}
            >
              {ko ? "삭제" : "Delete"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}

function NtpoBotMemberRow({
  bot,
  governed,
  canManage,
  canEdit,
  onEdit,
  onExport,
  onHide,
  onOpen,
  onDelete,
}: {
  readonly bot: BotProfile;
  readonly governed: boolean;
  readonly canManage: boolean;
  readonly canEdit: boolean;
  readonly onEdit: (bot: BotProfile) => void;
  readonly onExport: ((bot: BotProfile) => void) | undefined;
  readonly onOpen: (() => void) | undefined;
  readonly onHide: (bot: BotProfile, hidden: boolean) => void;
  readonly onDelete: (bot: BotProfile) => void;
}) {
  const ko = useResearchLocale() === "ko";
  const compact = useContext(CompactBotList);
  const status = useNtpoBotMemberStatus(bot);
  const { latest } = status;
  const count = governed ? status.sidebarWaitingCount : status.waitingCount;
  // The preview is what the bot last said or was asked; a new bot shows its purpose.
  const latestText = latest === undefined ? "" : ntpoBotPreviewText(latest.text);
  const line =
    latestText !== ""
      ? latest?.author === "person"
        ? ko
          ? `나 · ${latestText}`
          : `You: ${latestText}`
        : latestText
      : (bot.purpose ?? "");
  const params = useParams({ strict: false });
  const active =
    params.environmentId === bot.environmentId && params.threadId === bot.sessionThreadId;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size={compact ? "default" : "lg"}
        {...(compact && { tooltip: botPreviewTooltip(bot.name, line) })}
        className="group/bot-row relative gap-2.5 rounded-md"
        {...rowMenu(bot.name, [
          copyAction(ko ? "봇 이름 복사" : "Copy bot name", bot.name),
          canManage && {
            label: ko ? "프로필 편집" : "Edit",
            icon: "pencil",
            disabled: !canEdit,
            run: () => onEdit(bot),
          },
          onExport && {
            label: ko ? "설정 공유" : "Share setup",
            icon: "arrow-up-from-line",
            run: () => onExport(bot),
          },
          canManage && {
            label: bot.hidden ? (ko ? "다시 표시" : "Show") : ko ? "숨기기" : "Hide",
            icon: "archive",
            run: () => onHide(bot, !bot.hidden),
          },
          canManage && {
            label: ko ? "삭제" : "Delete",
            icon: "trash",
            destructive: true,
            separatorBefore: true,
            run: () => onDelete(bot),
          },
        ])}
        isActive={active}
        aria-current={active ? "page" : undefined}
        render={
          <Link
            to="/$environmentId/$threadId"
            onClick={onOpen}
            params={{ environmentId: bot.environmentId, threadId: bot.sessionThreadId }}
          />
        }
      >
        <NtpoBotSessionAvatar
          size={compact ? "sm" : "md"}
          place="list"
          surface="sidebar"
          waitingCount={count ?? 0}
          row={status}
          countInLabel={count !== undefined}
          emoji={ntpoBotMemberPicture(bot)}
          accent={ntpoBotAccent(bot)}
          threadRef={scopeThreadRef(bot.environmentId, bot.sessionThreadId)}
        />
        <NtpoBotSidebarLabel
          compact={compact}
          name={bot.name}
          at={count ? null : (latest?.at ?? null)}
          preview={line}
          signals={
            <>
              <NtpoBotRowSignals
                environmentId={bot.environmentId}
                botId={bot.botId}
                governed={governed}
                waiting={count}
                waitingState={status.sidebarWaitingState}
              />
              <NtpoBotWaitingMark count={count} />
            </>
          }
        />
      </SidebarMenuButton>
      {canManage || onExport !== undefined ? (
        <Menu>
          <BotMenuTrigger label={ko ? bot.name + " 옵션" : `${bot.name} options`} />
          <MenuPopup align="end">
            <HoldsNavigation />
            {canManage && (
              <MenuItem disabled={!canEdit} onClick={() => onEdit(bot)}>
                {ko ? "프로필 편집" : "Edit"}
              </MenuItem>
            )}
            {onExport !== undefined && (
              <MenuItem onClick={() => onExport(bot)}>{ko ? "설정 공유" : "Share setup"}</MenuItem>
            )}
            {canManage && (
              <>
                <MenuItem onClick={() => onHide(bot, bot.hidden !== true)}>
                  {ko
                    ? bot.hidden
                      ? "다시 표시"
                      : "숨기기"
                    : bot.hidden === true
                      ? "Show"
                      : "Hide"}
                </MenuItem>
                <MenuItem variant="destructive" onClick={() => onDelete(bot)}>
                  {ko ? "삭제" : "Delete"}
                </MenuItem>
              </>
            )}
          </MenuPopup>
        </Menu>
      ) : null}
      {bot.templateSetup !== undefined && <NtpoBotTemplateRetry bot={bot} />}
    </SidebarMenuItem>
  );
}

/** The main bot's row menu: Edit opens its profile. Absent where profiles can't be edited. */
export function NtpoBotMainMenu({
  environmentId,
  main,
}: {
  readonly environmentId: EnvironmentId;
  readonly main: BotProfile;
}) {
  const ko = useResearchLocale() === "ko";
  const presentation = useEnvironment(environmentId);
  const supported =
    presentation?.serverConfig?.environment.capabilities.ntpoBotProfileEdit === true;
  const canEdit = useAtomValue(
    supported ? channelEnvironment.updateBot.permissionAtom(environmentId) : NO_PERMISSION,
  );
  const update = useAtomCommand(channelEnvironment.updateBot, { reportFailure: false });
  const [editing, setEditing] = useState(false);
  const sharing = useNtpoBotPackageExport(environmentId);
  if ((!supported || !canEdit) && sharing.open === undefined) return null;
  return (
    <>
      <Menu>
        <BotMenuTrigger label={ko ? main.name + " 옵션" : `${main.name} options`} />
        <MenuPopup align="end">
          <HoldsNavigation />
          {canEdit && (
            <MenuItem onClick={() => setEditing(true)}>{ko ? "프로필 편집" : "Edit"}</MenuItem>
          )}
          {sharing.open !== undefined && (
            <MenuItem onClick={() => sharing.open?.(main)}>
              {ko ? "설정 공유" : "Share setup"}
            </MenuItem>
          )}
        </MenuPopup>
      </Menu>
      {sharing.dialog}
      {editing ? (
        <NtpoBotProfileDialog
          initial={main}
          photoKey={botPictureKey(main.environmentId, main.sessionThreadId)}
          instructionsEditable={
            presentation?.serverConfig?.environment.capabilities.ntpoBotInstructions === true
          }
          canSubmit={canEdit}
          onClose={() => setEditing(false)}
          onSubmit={async (changes) => {
            const result = await update({
              environmentId,
              input: { botId: main.botId, ...changes },
            });
            return result._tag === "Success"
              ? null
              : botManageFailure(squashAtomCommandFailure(result));
          }}
        />
      ) : null}
    </>
  );
}
