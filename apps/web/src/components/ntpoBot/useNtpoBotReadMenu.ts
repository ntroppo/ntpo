import type { ContextMenuItem } from "@ntpo/contracts";
import { useRef } from "react";
import type { KeyboardEvent, MouseEvent } from "react";

import { readLocalApi } from "~/localApi";

import { holdNavigation } from "~/lib/navigationHolds";
import { useMarkNtpoBotRead } from "./useNtpoBotWaitingCount";

type NtpoBotReadMenuAction = "mark-read";

const isMenuKey = (event: KeyboardEvent) =>
  event.key === "ContextMenu" || (event.shiftKey && event.key === "F10");

export function useNtpoBotReadMenu(
  count: number | undefined,
  botName = "ntpo bot",
  { holdsNewBotOpen = false }: { readonly holdsNewBotOpen?: boolean } = {},
) {
  const markRead = useMarkNtpoBotRead(botName);
  const unread = count !== undefined && count > 0;
  const open = useRef(false);
  const showMenu = async (position: { x: number; y: number }) => {
    const api = readLocalApi();
    if (!api || !markRead || open.current) return;
    const items: ContextMenuItem<NtpoBotReadMenuAction>[] = [
      { id: "mark-read", label: "Mark all as read", disabled: !unread },
    ];
    open.current = true;
    const release = holdsNewBotOpen ? holdNavigation() : null;
    const action = await api.contextMenu
      .show(items, position)
      .catch(() => null)
      .finally(() => release?.());
    open.current = false;
    if (action === "mark-read") await markRead();
  };
  const onContextMenu = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    const bounds = event.currentTarget.getBoundingClientRect();

    void showMenu(
      event.clientX === 0 && event.clientY === 0
        ? { x: bounds.left, y: bounds.bottom }
        : { x: event.clientX, y: event.clientY },
    );
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!isMenuKey(event)) return;
    event.preventDefault();
    const bounds = event.currentTarget.getBoundingClientRect();
    void showMenu({ x: bounds.left, y: bounds.bottom });
  };
  return markRead === null ? {} : { onContextMenu, onKeyDown };
}
