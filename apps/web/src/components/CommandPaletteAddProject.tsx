import {
  type AddProjectRemoteSource,
  type NewProjectPublishTarget,
} from "@ntpo/client-runtime/operations/projects";
import { sourceControlClients } from "@ntpo/client-runtime/source-control-clients";
import { CreationComputer } from "./CreationComputer";
import { CreationFolder } from "./CreationFolder";
import { useResearchLocale } from "~/research/i18n";
import type { EnvironmentId, SourceControlProviderKind } from "@ntpo/contracts";
import { FolderIcon, LinkIcon } from "~/components/solar";
import { type ReactNode, useState } from "react";

import { sourceControlIcon } from "~/sourceControlPresentation";
import { ITEM_ICON_CLASS } from "./CommandPalette.logic";
import { CommandPaletteTitleIcon } from "./CommandPaletteResults";
import { Button } from "./ui/button";
import { Kbd, KbdGroup } from "./ui/kbd";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "./ui/select";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";

export function remoteProjectSourceIcon(
  source: AddProjectRemoteSource,
  className: string,
): ReactNode {
  if (source === "url") return <LinkIcon className={className} />;
  const Icon = sourceControlIcon(sourceControlClients.get(source));
  return <Icon className={className} />;
}

export function sourceControlHostIcon(
  definition: NewProjectPublishTarget["definition"],
  className: string,
): ReactNode {
  const Icon = sourceControlIcon(definition);
  return <Icon className={className} />;
}

/** The input's trailing submit button for the add-project, clone, and new-project flows. */
export function CommandPaletteSubmitButton(props: {
  readonly id: string;
  readonly label: ReactNode;
  readonly shortcutLabel: string;
  readonly ariaLabel: string;
  readonly tooltip: ReactNode;
  readonly disabled: boolean;
  readonly onSubmit: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            id={props.id}
            variant="outline"
            size="xs"
            className="absolute inset-e-2.5 top-1/2 -translate-y-1/2"
            aria-label={props.ariaLabel}
            disabled={props.disabled}
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            onClick={props.onSubmit}
          />
        }
      >
        <span>{props.label}</span>
        <KbdGroup className="pointer-events-none -me-0.5">
          <Kbd>{props.shortcutLabel}</Kbd>
        </KbdGroup>
      </TooltipTrigger>
      <TooltipPopup side="top">{props.tooltip}</TooltipPopup>
    </Tooltip>
  );
}

/** The new-project form's one primary action, for people who click instead of pressing Enter. */
export function NewProjectCreateButton(props: {
  readonly id: string;
  readonly busy: boolean;
  readonly shortcutLabel: string;
  readonly disabled: boolean;
  readonly onSubmit: () => void;
}) {
  const labels = useNewProjectLabels();
  return (
    <Button
      id={props.id}
      className="shrink-0 max-sm:self-end"
      aria-label={`${labels.create} (${props.shortcutLabel})`}
      disabled={props.disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={props.onSubmit}
    >
      {props.busy ? labels.busy : labels.create}
    </Button>
  );
}

/**
 * Picks which host a new project publishes to. The row it sits in toggles on click, so the
 * picker keeps its clicks to itself. The row also cancels pointerdown to keep focus in the
 * input, which drops the mousedown Select opens on, so the picker opens on click instead.
 */
export function NewProjectPublishHostPicker(props: {
  readonly disabled: boolean;
  readonly targets: ReadonlyArray<NewProjectPublishTarget>;
  readonly value: SourceControlProviderKind;
  readonly onValueChange: (kind: SourceControlProviderKind) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <span
      className="flex"
      onClick={(event) => {
        event.stopPropagation();
        // React bubbles the popup's clicks here through its portal; only the
        // trigger opens the picker.
        if (!event.currentTarget.contains(event.target as Node)) return;
        if (!props.disabled) setOpen(true);
      }}
    >
      <Select
        disabled={props.disabled}
        open={open}
        onOpenChange={setOpen}
        value={props.value}
        onValueChange={(kind) => {
          if (kind !== null) props.onValueChange(kind);
        }}
      >
        <SelectTrigger size="xs" variant="ghost" aria-label="Host for the new repository">
          <SelectValue>
            {(kind: SourceControlProviderKind) => sourceControlClients.get(kind).label}
          </SelectValue>
        </SelectTrigger>
        <SelectPopup align="end" alignItemWithTrigger={false}>
          {props.targets.map((target) => (
            <SelectItem key={target.definition.kind} hideIndicator value={target.definition.kind}>
              <span className="inline-flex items-center gap-1.5">
                {sourceControlHostIcon(target.definition, "size-3.5")}
                {target.definition.label}
              </span>
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </span>
  );
}

export function NewProjectSummary(props: {
  readonly name: string;
  readonly pathPreview: string;
  readonly projectsRoot: string | null;
  readonly location: {
    environmentId: EnvironmentId;
    machines: readonly { environmentId: EnvironmentId; label: string }[];
    sshHosts?: readonly string[];
    connectingSshAlias?: string | null;
    busy: boolean;
    customParent: boolean;
    parentDirectory?: string | undefined;
    switchMachine: (id: EnvironmentId) => void;
    onConnectSsh?: (alias: string) => void;
    setParent: (path?: string) => void;
  };
}) {
  const ko = useResearchLocale() === "ko";
  const loc = props.location;
  const label = loc.machines.find((m) => m.environmentId === loc.environmentId)?.label;
  const machines = loc.machines.map((m) => ({ value: m.environmentId, label: m.label }));
  const preview = props.name ? props.pathPreview : props.projectsRoot;
  return (
    <div className="grid shrink-0 gap-3 border-b border-border/60 px-4 py-3 text-sm">
      <CreationComputer
        machines={machines}
        {...(loc.sshHosts ? { sshHosts: loc.sshHosts } : {})}
        {...(loc.connectingSshAlias !== undefined
          ? { connectingSshAlias: loc.connectingSshAlias }
          : {})}
        {...(loc.onConnectSsh ? { onConnectSsh: loc.onConnectSsh } : {})}
        value={loc.environmentId}
        disabled={loc.busy}
        onChange={loc.switchMachine}
      />
      <div className="flex flex-wrap items-center gap-2">
        <span className="me-auto flex items-center gap-2 text-muted-foreground">
          <FolderIcon aria-hidden className="size-4" />
          {props.name
            ? ko
              ? "생성 예정 경로"
              : "Planned project path"
            : ko
              ? "상위 폴더"
              : "Parent folder"}
        </span>
        {loc.parentDirectory && (
          <Button
            size="compact"
            variant="ghost-muted"
            disabled={loc.busy}
            onClick={() => loc.setParent()}
          >
            {ko ? "기본 위치" : "Reset"}
          </Button>
        )}
        {loc.customParent && label && (
          <CreationFolder
            key={loc.environmentId}
            projectName={props.name}
            environmentId={loc.environmentId}
            machine={label}
            initialPath={loc.parentDirectory}
            disabled={loc.busy}
            onPick={loc.setParent}
          />
        )}
      </div>
      {label && preview && (
        <bdi
          dir="ltr"
          className="-mt-1 max-h-24 overflow-auto select-text rounded-md bg-muted/40 px-3 py-2 text-sm leading-relaxed wrap-anywhere text-foreground"
          aria-live="polite"
        >
          {preview}
        </bdi>
      )}
      {!label && (
        <p role="alert">{ko ? "연결된 컴퓨터를 선택해 주세요." : "Choose a connected computer."}</p>
      )}
    </div>
  );
}

export function RemoteRepositorySummary(props: {
  readonly source: AddProjectRemoteSource;
  readonly title: string;
  readonly description: string;
}) {
  return (
    <div className="shrink-0 p-2 pb-0">
      <div className="px-2 py-1.5 font-medium text-muted-foreground text-xs">Repository</div>
      <div className="flex min-h-8 items-center gap-2 rounded-sm px-2 py-1.5">
        <CommandPaletteTitleIcon>
          {remoteProjectSourceIcon(props.source, ITEM_ICON_CLASS)}
        </CommandPaletteTitleIcon>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-foreground text-sm">{props.title}</span>
          <span className="truncate text-muted-foreground/85 text-xs">{props.description}</span>
        </span>
      </div>
    </div>
  );
}

export function useNewProjectLabels() {
  const ko = useResearchLocale() === "ko";
  return {
    existing: ko ? "기존 프로젝트 추가" : "Add existing project",
    existingFolder: ko ? "기존 폴더" : "Existing folder",
    source: ko ? "폴더 열기 또는 저장소 복제" : "Open a folder or clone a repository",
    name: ko ? "프로젝트 이름" : "Project name",
    account: (host: string) => (ko ? `내 ${host} 계정` : `Your ${host} account`),
    options: ko ? "선택 사항" : "Options",
    busy: ko ? "만드는 중" : "Creating",
    create: ko ? "만들기" : "Create",
    publish: (host: string | null) =>
      host
        ? ko
          ? `${host}에 비공개 저장소 만들기`
          : `Create private repository on ${host}`
        : ko
          ? "비공개 저장소 만들기"
          : "Create private repository",
  };
}
