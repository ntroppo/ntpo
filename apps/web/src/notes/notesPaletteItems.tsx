import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";
import { FileTextIcon, PanelLeftIcon, SquarePenIcon } from "~/components/solar";
import { ITEM_ICON_CLASS, type CommandPaletteActionItem } from "../components/CommandPalette.logic";
import {
  isWideViewport,
  readNotesListCollapsed,
  toggleNotesListCollapsed,
} from "./notesListCollapse";
import { isNotesPageOpen } from "./notesPageVisibility";

export function notesPaletteItems(
  navigate: (to: { to: "/notes"; search: { create?: true } }) => Promise<void>,
  canCreateNote: boolean,
): CommandPaletteActionItem[] {
  if (!isNtpoFeatureEnabled("notes")) return [];
  const open: CommandPaletteActionItem = {
    kind: "action",
    value: "action:notes",
    searchTerms: ["notes", "markdown", "ideas", "notebook"],
    title: "Open notes",
    icon: <FileTextIcon className={ITEM_ICON_CLASS} />,
    run: () => navigate({ to: "/notes", search: {} }),
  };
  const items = [open];
  if (canCreateNote)
    items.push({
      kind: "action",
      value: "action:new-note",
      searchTerms: ["new note", "create note", "idea", "markdown"],
      title: "New note",
      icon: <SquarePenIcon className={ITEM_ICON_CLASS} />,
      run: () => navigate({ to: "/notes", search: { create: true } }),
    });
  if (isNotesPageOpen() && isWideViewport())
    items.push({
      kind: "action",
      value: "action:notes-toggle-list",
      searchTerms: ["notes list", "hide notes", "show notes", "sidebar", "collapse"],
      title: readNotesListCollapsed() ? "Show notes list" : "Hide notes list",
      icon: <PanelLeftIcon className={ITEM_ICON_CLASS} />,
      shortcutCommand: "notes.toggleList",
      run: async () => toggleNotesListCollapsed(),
    });
  return items;
}
