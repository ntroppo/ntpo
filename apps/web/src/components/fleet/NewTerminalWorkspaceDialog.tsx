import { useState } from "react";
import { cn } from "../../lib/utils";
import { homeProjectKey } from "../../research/home/homeProject";
import { useResearchLocale } from "../../research/i18n";
import { useProjects } from "../../state/entities";
import { useTerminalDevices } from "./useTerminalDevices";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { LayoutGlyph } from "./TerminalLayoutMenu";
import { TERMINAL_LAYOUT_PRESETS, type TerminalLayoutId } from "./terminalLayouts";
import type { NewWorkspaceDefaults } from "./terminalWorkspaceRequest";
import {
  freshPanes,
  type SavedTerminalPane,
  type WorkspaceProject,
} from "./terminalWorkspacesStore";

const NO_PROJECT = "none";
const SPLITS = TERMINAL_LAYOUT_PRESETS.filter((preset) => preset.slots > 1);

type Create = (
  layout: TerminalLayoutId,
  panes: readonly SavedTerminalPane[],
  project: WorkspaceProject | null,
) => void;

export function NewTerminalWorkspaceDialog({
  defaults,
  onClose,
  onCreate,
}: {
  readonly defaults: NewWorkspaceDefaults | null;
  readonly onClose: () => void;
  readonly onCreate: Create;
}) {
  return (
    <Dialog
      open={defaults !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup className="max-w-md">
        {defaults ? <Form defaults={defaults} onClose={onClose} onCreate={onCreate} /> : null}
      </DialogPopup>
    </Dialog>
  );
}

function Form({
  defaults,
  onClose,
  onCreate,
}: {
  readonly defaults: NewWorkspaceDefaults;
  readonly onClose: () => void;
  readonly onCreate: Create;
}) {
  const ko = useResearchLocale() === "ko";
  const { aliases, isPending } = useTerminalDevices();
  const projects = useProjects().filter(
    (project) => project.archivedAt == null && !project.isScratch,
  );
  const [projectId, setProjectId] = useState(defaults.project?.id ?? NO_PROJECT);
  const [layout, setLayout] = useState<TerminalLayoutId>("split-2-h");
  const [picked, setPicked] = useState<readonly string[] | null>(
    defaults.alias ? [defaults.alias] : null,
  );
  // The list arrives after the dialog; until something is picked, the first device stands in.
  const chosen = (picked ?? aliases.slice(0, 1)).filter((alias) => aliases.includes(alias));
  const project = projects.find((candidate) => homeProjectKey(candidate) === projectId);
  const none = ko ? "프로젝트 없음" : "Without project";
  const label = "text-sm font-medium text-foreground";
  return (
    <>
      <DialogHeader>
        <DialogTitle>{ko ? "새 구성" : "New layout"}</DialogTitle>
      </DialogHeader>
      <DialogPanel>
        <div className="space-y-2">
          <p className={label}>{ko ? "프로젝트" : "Project"}</p>
          <Select value={projectId} onValueChange={(value) => setProjectId(value ?? NO_PROJECT)}>
            <SelectTrigger aria-label={ko ? "프로젝트" : "Project"}>
              <SelectValue>{project?.title ?? none}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              <SelectItem value={NO_PROJECT}>{none}</SelectItem>
              {projects.map((candidate) => (
                <SelectItem key={homeProjectKey(candidate)} value={homeProjectKey(candidate)}>
                  {candidate.title}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
        <div className="space-y-1" role="group" aria-label={ko ? "기기" : "Devices"}>
          <p className={label}>{ko ? "기기" : "Devices"}</p>
          {aliases.length === 0 ? (
            <p className="py-1 text-sm text-muted-foreground">
              {isPending
                ? ko
                  ? "기기를 확인하는 중이에요…"
                  : "Checking devices…"
                : ko
                  ? "등록한 기기가 없어요. 사이드바의 기기에서 먼저 추가해 주세요."
                  : "No devices yet. Add one under Devices in the sidebar."}
            </p>
          ) : (
            <div className="max-h-[30dvh] overflow-y-auto">
              {aliases.map((alias) => (
                <label
                  key={alias}
                  className="flex min-h-8 cursor-pointer items-center gap-3 rounded-md px-1 text-sm hover:bg-accent"
                >
                  <Checkbox
                    checked={chosen.includes(alias)}
                    onCheckedChange={(checked) =>
                      setPicked(
                        checked ? [...chosen, alias] : chosen.filter((entry) => entry !== alias),
                      )
                    }
                  />
                  <span className="min-w-0 wrap-anywhere">{alias}</span>
                </label>
              ))}
            </div>
          )}
        </div>
        <div className="space-y-2" role="group" aria-label={ko ? "창 나누기" : "Split"}>
          <p className={label}>{ko ? "창 나누기" : "Split"}</p>
          <div className="grid grid-cols-4 gap-1.5">
            {SPLITS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                aria-pressed={preset.id === layout}
                onClick={() => setLayout(preset.id)}
                className={cn(
                  "flex flex-col items-center gap-1 rounded-md border p-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  preset.id === layout
                    ? "border-info-foreground text-foreground"
                    : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                <LayoutGlyph preset={preset} className="size-6" />
                <span className="whitespace-nowrap">{ko ? preset.koLabel : preset.label}</span>
              </button>
            ))}
          </div>
        </div>
      </DialogPanel>
      <DialogFooter>
        <Button variant="ghost-muted" onClick={onClose}>
          {ko ? "취소" : "Cancel"}
        </Button>
        <Button
          disabled={chosen.length === 0}
          onClick={() => {
            onClose();
            onCreate(
              layout,
              freshPanes(layout, chosen, ko),
              project ? { id: homeProjectKey(project), name: project.title } : null,
            );
          }}
        >
          {ko ? "만들고 열기" : "Create and open"}
        </Button>
      </DialogFooter>
    </>
  );
}
