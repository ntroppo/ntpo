import { useState, type ReactNode } from "react";
import { isElectron } from "../../env";
import { homeProjectKey } from "../../research/home/homeProject";
import { useResearchLocale } from "../../research/i18n";
import { OpenWorkspaces } from "../../research/shell/OpenWorkspaces";
import { useProjects } from "../../state/entities";
import { EllipsisIcon, PencilIcon, PlusIcon, TrashIcon, FolderIcon } from "../solar";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import { SidebarInset } from "../ui/sidebar";
import { Tabs, TabsList, TabsPanel, TabsTab } from "../ui/tabs";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { useDeviceTasks } from "./deviceTasks";
import { deviceTerminalErrors } from "./deviceTerminalErrors";
import { LayoutGlyph } from "./TerminalLayoutMenu";
import { getTerminalLayoutPreset } from "./terminalLayouts";
import {
  byRecent,
  sessionPanes,
  useSavedTerminalWorkspaces,
  workspaceAliases,
  workspaceTitle,
  type SavedTerminalPane,
  type SavedTerminalWorkspace,
} from "./terminalWorkspacesStore";
import { useTerminalDevices } from "./useTerminalDevices";

const NO_PROJECT = "none";
const MAX_PLACES = 6;

type Group = {
  readonly id: string;
  readonly title: string;
  readonly workspaces: readonly SavedTerminalWorkspace[];
};

export function TerminalWorkspacesPage({
  openIds,
  onOpen,
  onOpenSessions,
  onNew,
  onRemove,
}: {
  readonly openIds: ReadonlySet<string>;
  readonly onOpen: (workspace: SavedTerminalWorkspace) => void;
  readonly onOpenSessions: (panes: readonly Omit<SavedTerminalPane, "slot">[]) => void;
  readonly onNew: () => void;
  readonly onRemove: (id: string) => void;
}) {
  const ko = useResearchLocale() === "ko";
  const { workspaces, rename, setProject } = useSavedTerminalWorkspaces();
  const { aliases } = useTerminalDevices();
  const projects = useProjects().filter(
    (project) => project.archivedAt == null && !project.isScratch,
  );
  const [renaming, setRenaming] = useState<SavedTerminalWorkspace | null>(null);
  const recent = byRecent(workspaces);
  const title = ko ? "워크스페이스" : "Workspaces";

  const byProject = new Map<string, Group>();
  for (const workspace of recent) {
    const id = workspace.projectId ?? NO_PROJECT;
    const group = byProject.get(id);
    byProject.set(id, {
      id,
      title:
        id === NO_PROJECT
          ? ko
            ? "프로젝트 없음"
            : "Without project"
          : (projects.find((project) => homeProjectKey(project) === id)?.title ??
            workspace.projectName ??
            id),
      workspaces: [...(group?.workspaces ?? []), workspace],
    });
  }
  // Layouts without a project come last, whatever was opened most recently.
  const projectGroups = [...byProject.values()].toSorted(
    (left, right) => Number(left.id === NO_PROJECT) - Number(right.id === NO_PROJECT),
  );
  const devices = [...new Set([...aliases, ...recent.flatMap(workspaceAliases)])];

  const row = (workspace: SavedTerminalWorkspace) => (
    <WorkspaceRow
      key={workspace.id}
      workspace={workspace}
      ko={ko}
      open={openIds.has(workspace.id)}
      projects={projects.map((project) => ({ id: homeProjectKey(project), name: project.title }))}
      onOpen={() => onOpen(workspace)}
      onRename={() => setRenaming(workspace)}
      onProject={(project) => setProject(workspace.id, project)}
      onRemove={() => onRemove(workspace.id)}
    />
  );
  const empty = (
    <p className="py-10 text-center text-sm text-muted-foreground">
      {ko
        ? "아직 저장한 구성이 없어요. 터미널을 나눠 열면 여기에 자동으로 저장돼요."
        : "No layouts yet. Split a terminal and it is saved here automatically."}
    </p>
  );
  return (
    <SidebarInset>
      <div className="flex h-dvh min-h-0 flex-col overflow-hidden">
        <WorkspacePageHeader electron={isElectron} className="gap-2">
          <h1 className="shrink-0">{title}</h1>
          <OpenWorkspaces />
        </WorkspacePageHeader>
        <main className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
          <WorkspacePageContainer>
            <Tabs defaultValue="project">
              <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
                <TabsList aria-label={title} className="w-fit">
                  <TabsTab value="project">{ko ? "프로젝트별" : "By project"}</TabsTab>
                  <TabsTab value="device">{ko ? "기기별" : "By device"}</TabsTab>
                </TabsList>
                <Button size="sm" onClick={onNew}>
                  <PlusIcon aria-hidden />
                  {ko ? "새 구성" : "New layout"}
                </Button>
              </div>
              <TabsPanel value="project">
                <div className="flex flex-col gap-6">
                  {projectGroups.length === 0
                    ? empty
                    : projectGroups.map((group) => (
                        <Section key={group.id} title={group.title}>
                          {group.workspaces.map(row)}
                        </Section>
                      ))}
                </div>
              </TabsPanel>
              <TabsPanel value="device">
                <div className="flex flex-col gap-6">
                  {devices.length === 0 ? (
                    <p className="py-10 text-center text-sm text-muted-foreground">
                      {ko
                        ? "등록한 기기가 없어요. 사이드바의 기기에서 먼저 추가해 주세요."
                        : "No devices yet. Add one under Devices in the sidebar."}
                    </p>
                  ) : (
                    devices.map((alias) => (
                      <DeviceSection
                        key={alias}
                        alias={alias}
                        ko={ko}
                        registered={aliases.includes(alias)}
                        onOpenSessions={onOpenSessions}
                      >
                        {recent
                          .filter((workspace) => workspaceAliases(workspace).includes(alias))
                          .map(row)}
                      </DeviceSection>
                    ))
                  )}
                </div>
              </TabsPanel>
            </Tabs>
          </WorkspacePageContainer>
        </main>
      </div>
      <Dialog
        open={renaming !== null}
        onOpenChange={(open) => {
          if (!open) setRenaming(null);
        }}
      >
        <DialogPopup className="max-w-sm">
          {renaming ? (
            <RenameForm
              ko={ko}
              workspace={renaming}
              onClose={() => setRenaming(null)}
              onRename={(name) => rename(renaming.id, name)}
            />
          ) : null}
        </DialogPopup>
      </Dialog>
    </SidebarInset>
  );
}

function Section({
  title,
  detail,
  action,
  children,
}: {
  readonly title: string;
  readonly detail?: ReactNode;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section aria-label={title}>
      <div className="mb-2 flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1">
        <h2 className="min-w-0 truncate text-sm font-medium text-foreground">{title}</h2>
        {detail ? <span className="text-xs text-muted-foreground">{detail}</span> : null}
        {action ? <div className="ml-auto">{action}</div> : null}
      </div>
      <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border bg-card empty:hidden">
        {children}
      </ul>
    </section>
  );
}

function DeviceSection({
  alias,
  ko,
  registered,
  onOpenSessions,
  children,
}: {
  readonly alias: string;
  readonly ko: boolean;
  readonly registered: boolean;
  readonly onOpenSessions: (panes: readonly Omit<SavedTerminalPane, "slot">[]) => void;
  readonly children: readonly ReactNode[];
}) {
  const { devices, refresh } = useDeviceTasks();
  const snapshot = devices.get(alias);
  const sessions = snapshot?.kind === "list" ? sessionPanes(alias, snapshot.panes) : [];
  const shown = Math.min(MAX_PLACES, sessions.length);
  const loading = snapshot?.kind === "loading";
  const detail = !registered
    ? ko
      ? "등록에서 빠진 기기예요."
      : "No longer registered."
    : loading
      ? ko
        ? "확인 중…"
        : "Checking…"
      : snapshot?.kind === "error"
        ? deviceTerminalErrors[snapshot.code][ko ? 0 : 1]
        : snapshot?.kind === "list" && sessions.length === 0
          ? ko
            ? "실행 중인 세션이 없어요."
            : "No running sessions."
          : null;
  return (
    <Section
      title={alias}
      detail={detail}
      action={
        !registered || loading ? null : sessions.length > 0 ? (
          <Button size="xs" variant="outline" onClick={() => onOpenSessions(sessions)}>
            {ko
              ? shown < sessions.length
                ? `실행 중인 세션 ${sessions.length}개 중 ${shown}개 열기`
                : `실행 중인 세션 모두 열기 (${shown})`
              : shown < sessions.length
                ? `Open ${shown} of ${sessions.length} running sessions`
                : `Open all running sessions (${shown})`}
          </Button>
        ) : snapshot?.kind === "list" ? null : (
          <Button size="xs" variant="outline" onClick={() => void refresh(alias)}>
            {snapshot?.kind === "error"
              ? ko
                ? "다시 연결"
                : "Reconnect"
              : ko
                ? "기기 연결"
                : "Connect device"}
          </Button>
        )
      }
    >
      {children.length > 0 ? (
        children
      ) : (
        <li className="px-4 py-3 text-xs text-muted-foreground">
          {ko ? "저장한 구성이 없어요." : "No saved layouts."}
        </li>
      )}
    </Section>
  );
}

function WorkspaceRow({
  workspace,
  ko,
  open,
  projects,
  onOpen,
  onRename,
  onProject,
  onRemove,
}: {
  readonly workspace: SavedTerminalWorkspace;
  readonly ko: boolean;
  readonly open: boolean;
  readonly projects: readonly { readonly id: string; readonly name: string }[];
  readonly onOpen: () => void;
  readonly onRename: () => void;
  readonly onProject: (project: { readonly id: string; readonly name: string } | null) => void;
  readonly onRemove: () => void;
}) {
  const preset = getTerminalLayoutPreset(workspace.layout);
  const name = workspaceTitle(workspace, ko);
  const detail = [
    ko ? preset.koLabel : preset.label,
    workspaceAliases(workspace).join(", "),
    open ? (ko ? "열려 있어요" : "Open") : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="flex items-center gap-3 px-4 py-2.5">
      <LayoutGlyph preset={preset} className="size-6 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">{name}</p>
        <p className="truncate text-xs text-muted-foreground">{detail}</p>
      </div>
      <Button
        size="xs"
        variant="outline"
        aria-label={ko ? `${name} 열기` : `Open ${name}`}
        onClick={onOpen}
      >
        {ko ? "열기" : "Open"}
      </Button>
      <Menu>
        <MenuTrigger
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={ko ? `${name} 메뉴` : `${name} menu`}
            />
          }
        >
          <EllipsisIcon aria-hidden />
        </MenuTrigger>
        <MenuPopup align="end">
          <MenuItem onClick={onRename}>
            <PencilIcon aria-hidden />
            {ko ? "이름 바꾸기" : "Rename"}
          </MenuItem>
          <MenuSub>
            <MenuSubTrigger>
              <FolderIcon aria-hidden />
              {ko ? "프로젝트 바꾸기" : "Change project"}
            </MenuSubTrigger>
            <MenuSubPopup className="max-h-80 max-w-64 overflow-y-auto">
              <MenuRadioGroup
                value={workspace.projectId ?? NO_PROJECT}
                onValueChange={(value) =>
                  onProject(projects.find((project) => project.id === value) ?? null)
                }
              >
                <MenuRadioItem value={NO_PROJECT} closeOnClick>
                  {ko ? "프로젝트 없음" : "Without project"}
                </MenuRadioItem>
                {projects.map((project) => (
                  <MenuRadioItem key={project.id} value={project.id} closeOnClick>
                    <span className="truncate">{project.name}</span>
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuSubPopup>
          </MenuSub>
          <MenuSeparator />
          <MenuItem variant="destructive" onClick={onRemove}>
            <TrashIcon aria-hidden />
            {ko ? "삭제" : "Delete"}
          </MenuItem>
        </MenuPopup>
      </Menu>
    </li>
  );
}

function RenameForm({
  ko,
  workspace,
  onClose,
  onRename,
}: {
  readonly ko: boolean;
  readonly workspace: SavedTerminalWorkspace;
  readonly onClose: () => void;
  readonly onRename: (name: string) => void;
}) {
  const [name, setName] = useState(workspace.name);
  const label = ko ? "구성 이름" : "Layout name";
  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        onRename(name.trim());
        onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>{ko ? "이름 바꾸기" : "Rename"}</DialogTitle>
      </DialogHeader>
      <DialogPanel>
        <Input
          autoFocus
          aria-label={label}
          // An empty name goes back to the devices the layout uses.
          placeholder={workspaceTitle({ ...workspace, name: "" }, ko)}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </DialogPanel>
      <DialogFooter>
        <Button type="button" variant="ghost-muted" onClick={onClose}>
          {ko ? "취소" : "Cancel"}
        </Button>
        <Button type="submit">{ko ? "저장" : "Save"}</Button>
      </DialogFooter>
    </form>
  );
}
