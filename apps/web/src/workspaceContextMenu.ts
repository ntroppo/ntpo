import type { MouseEvent } from "react";
import { contextMenuSourceOf, openContextMenuFromKeyboard } from "./contextMenuSource";
import { showContextMenuFallback } from "./contextMenuFallback";
import { writeTextToClipboard } from "./hooks/useCopyToClipboard";
import { toastManager } from "./components/ui/toast";
import { getResearchLocale } from "./research/i18n";

type Action = {
  label: string;
  icon: string;
  disabled?: boolean;
  destructive?: boolean;
  separatorBefore?: boolean;
  run: () => void | Promise<void>;
};

export function rowMenu(title: string, items: (Action | false | undefined)[]) {
  return {
    onKeyDown: openContextMenuFromKeyboard,
    onContextMenu: (event: MouseEvent<HTMLElement>) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      const node = event.currentTarget;
      const actions = items.filter((item): item is Action => !!item);
      const rect = node.getBoundingClientRect();
      const source = contextMenuSourceOf(event);
      const pos =
        source === "keyboard" || (!event.clientX && !event.clientY)
          ? { x: rect.left, y: rect.bottom }
          : { x: event.clientX, y: event.clientY };
      if (source === "keyboard") node.focus({ preventScroll: true });
      void showContextMenuFallback(
        [
          ...(title ? [{ id: "title", label: title, header: true }] : []),
          ...actions.map(({ run: _run, ...item }, i) => ({ ...item, id: String(i) })),
        ],
        pos,
        source,
      )
        .then((id) => {
          if (id !== null && node.isConnected) return actions[Number(id)]?.run();
        })
        .catch(() => {
          toastManager.add({
            type: "error",
            title:
              getResearchLocale() === "ko"
                ? "작업을 완료하지 못했어요."
                : "Could not complete this action.",
          });
        });
    },
  };
}

export function copyAction(label: string, text: string): Action {
  return {
    label,
    icon: "copy",
    run: async () => {
      await writeTextToClipboard(text);
    },
  };
}

export function selectedTextMenu(event: MouseEvent<HTMLElement>) {
  if (
    event.defaultPrevented ||
    !(event.target instanceof Element) ||
    event.target.closest(
      "input,textarea,[contenteditable=true],img,video,canvas,[role=menu],.xterm",
    )
  )
    return;
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.containsNode(event.target, true)) return;
  const text = selection.toString();
  if (!text) return;
  const ko = getResearchLocale() === "ko";
  const link = event.target.closest("a");
  rowMenu("", [
    copyAction(ko ? "선택한 텍스트 복사" : "Copy selection", text),
    !!link && copyAction(ko ? "링크 복사" : "Copy link", link.href),
    {
      icon: "text-search",
      label: ko ? "전체 선택" : "Select all",
      run: () => {
        const target = event.target;
        if (target instanceof Element)
          selection.selectAllChildren(target.closest("article,pre,[role=tabpanel],main") ?? target);
      },
    },
  ]).onContextMenu(event);
}
