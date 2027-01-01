import type { IconNode } from "./iconNode";
import * as solar from "./solar.generated";

export const Box = solar.box;

export const CONTEXT_MENU_ICONS: Readonly<Record<string, IconNode>> = {
  archive: solar.archive,
  x: solar.close,
  "arrow-left": solar.arrowLeft,
  "arrow-right": solar.arrowRight,
  layers: solar.layers,
  check: solar.check,
  "arrow-up-from-line": solar.arrowUpFromLine,
  timer: solar.stopwatch,
  "chevron-right": solar.altArrowRight,
  "circle-check": solar.checkCircle,
  clock: solar.clockCircle,
  pencil: solar.pen,
  copy: solar.copy,
  flag: solar.flag,
  folder: solar.folder,
  "git-branch": solar.gitBranch,
  "git-fork": solar.gitFork,
  hash: solar.hashtag,
  "mail-open": solar.letterOpened,
  "message-square-plus": solar.chatRoundAdd,
  pin: solar.pin,
  "pin-off": solar.pin,
  "refresh-cw": solar.refresh,
  settings: solar.settings,
  "folder-plus": solar.addFolder,
  "folder-tree": solar.folderTree,
  "text-search": solar.fileSearch,
  trash: solar.trashBinMinimalistic,
};

export function iconSvgMarkup(node: IconNode): string {
  const children = node
    .map(([tag, attrs]) => {
      const attributes = Object.entries(attrs)
        .map(([name, value]) => " " + name + '="' + value + '"')
        .join("");
      return "<" + tag + attributes + "/>";
    })
    .join("");
  return (
    '<svg width="100%" height="100%" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
    children +
    "</svg>"
  );
}
