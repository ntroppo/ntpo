import {
  isNtpoBotConversationThreadId,
  isChannelWorkerThreadId,
  isRemoteChannelWorkerThreadId,
} from "@ntpo/contracts";
import { useShallow } from "zustand/react/shallow";
import { composerDraftHasUserContent, DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { useGlobalAgentStore } from "~/globalAgentStore";
import { composerFileLinksToPlainText } from "@ntpo/shared/composerInlineTokens";
import { assistantCitationsToPlainText } from "@ntpo/shared/assistantCitations";
import { replaceComposerContextReferences } from "@ntpo/shared/composerContextReferences";
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { scopedThreadKey, scopeThreadRef } from "@ntpo/client-runtime/environment";
import type { EnvironmentProject, EnvironmentThreadShell } from "@ntpo/client-runtime/state/shell";
import { homeProjectKey } from "~/research/home/homeProject";
import type { HomeStudy } from "~/research/home/useHomeStudies";
import { studyInfo } from "~/research/study/studyNavigation";
import { readPosition, writePosition } from "~/research/shell/readingPosition";
import { setWorkspaceView } from "~/research/shell/workspaceView";
import { buildThreadRouteParams } from "~/threadRoutes";
import { rowMenu } from "~/workspaceContextMenu";
import { LinkIcon } from "../solar";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogPanel,
  DialogFooter,
} from "../ui/dialog";

type Source = { id: string; title: string } & (
  | { study: HomeStudy }
  | { draft: DraftId }
  | { thread: EnvironmentThreadShell }
);

// A shortcut is only a reference. Rebuild the list from currently visible sources on every refresh.
export function useScratchSources(
  ko: boolean,
  projects: readonly EnvironmentProject[],
  threads: readonly EnvironmentThreadShell[],
  studies: Map<string, HomeStudy[]>,
) {
  const sources = new Map<string, Source[]>();
  const scratch = new Set<string>();
  for (const project of projects) {
    if (!project.isScratch || project.archivedAt != null) continue;
    const key = homeProjectKey(project);
    scratch.add(JSON.stringify([project.environmentId, project.id]));
    const list = sources.get(project.environmentId) ?? [];
    for (const study of studies.get(key) ?? []) {
      const current = study.state.study;
      if (current?.studyId && current.threadId && !isNtpoBotConversationThreadId(current.threadId))
        list.push({
          id: JSON.stringify(["study", key, current.studyId, current.threadId]),
          title: studyInfo(study.state).title,
          study,
        });
    }
    sources.set(project.environmentId, list);
  }
  const knownThreads = new Set<string>();
  if (scratch.size)
    for (const thread of threads) {
      if (
        thread.archivedAt != null ||
        isNtpoBotConversationThreadId(thread.id) ||
        isChannelWorkerThreadId(thread.id) ||
        isRemoteChannelWorkerThreadId(thread.id) ||
        (thread.source?.launchedBy?.kind === "launch" &&
          thread.source.launchedBy.workKind === "chore") ||
        !scratch.has(JSON.stringify([thread.environmentId, thread.projectId]))
      )
        continue;
      knownThreads.add(JSON.stringify([thread.environmentId, thread.projectId, thread.id]));
      sources.get(thread.environmentId)?.push({
        id: JSON.stringify(["chat", thread.projectId, thread.id]),
        title: thread.title,
        thread,
      });
    }
  const sessions = useComposerDraftStore((store) => store.draftThreadsByThreadKey);
  const globalDraft = useGlobalAgentStore((store) => store.ref?.draftId);
  const previews = useComposerDraftStore(
    useShallow((store) => {
      const summaries: Record<string, string> = {};
      for (const [key, session] of Object.entries(sessions)) {
        if (
          session.promotedTo != null ||
          key === globalDraft ||
          !scratch.has(JSON.stringify([session.environmentId, session.projectId]))
        )
          continue;
        const draft = store.draftsByThreadKey[key];
        if (!draft || !composerDraftHasUserContent(draft)) continue;
        const plain = assistantCitationsToPlainText(
          composerFileLinksToPlainText(
            replaceComposerContextReferences(draft.prompt, (x) => x.label),
          ),
        );
        summaries[key] =
          plain.trim().split("\n", 1)[0]?.slice(0, 80) || (ko ? "첨부 자료" : "Attachments");
      }
      return summaries;
    }),
  );
  for (const [key, title] of Object.entries(previews)) {
    const session = sessions[key];
    if (!session) continue;
    const list = sources.get(session.environmentId);
    const id = JSON.stringify(["chat", session.projectId, session.threadId]);
    if (
      list &&
      !knownThreads.has(
        JSON.stringify([session.environmentId, session.projectId, session.threadId]),
      )
    )
      list.push({ id, title, draft: DraftId.make(key) });
  }
  return sources;
}

function load(key: string) {
  try {
    const ids: unknown = JSON.parse(readPosition(key) ?? "[]");
    if (Array.isArray(ids) && ids.every((id): id is string => typeof id === "string"))
      return new Set<string>(ids);
  } catch {
    /* A damaged list must not prevent opening the source. */
  }
  return new Set<string>();
}

type Props = {
  project: EnvironmentProject;
  sources: Source[];
  ko: boolean;
  editing: boolean;
  edit: (show: boolean) => void;
  openStudy: (study: HomeStudy) => Promise<boolean>;
  run: (action: () => Promise<boolean>) => Promise<void>;
};
export function ProjectShortcuts({ project, sources, ko, editing, edit, openStudy, run }: Props) {
  const key = "project-shortcuts:" + homeProjectKey(project);
  const [selected, set] = useState(() => load(key));
  const navigate = useNavigate();
  const manage = ko ? "프로젝트에 정리" : "Organize in project";
  const open = async (source: Source) => {
    if ("study" in source) return openStudy(source.study);
    if ("draft" in source) {
      await navigate({ to: "/draft/$draftId", params: { draftId: source.draft } });
      return true;
    }
    const ref = scopeThreadRef(source.thread.environmentId, source.thread.id);
    setWorkspaceView(scopedThreadKey(ref), "chat");
    await navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
    return true;
  };
  const label = (source: Source) =>
    "draft" in source
      ? ko
        ? "초안"
        : "Draft"
      : "study" in source
        ? ko
          ? "보고서"
          : "Report"
        : ko
          ? "대화"
          : "Chat";
  return (
    <>
      {sources
        .filter((source) => selected.has(source.id))
        .map((source) => (
          <div className="ml-4 border-l border-sidebar-border pl-1.5" key={source.id}>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="sm-multiline"
                    className="w-full items-start justify-start text-left"
                    onClick={() => void run(() => open(source))}
                    {...rowMenu(source.title, [
                      { icon: "folder", label: manage, run: () => edit(true) },
                    ])}
                  />
                }
              >
                {" "}
                <LinkIcon aria-hidden className="mt-0.5 size-4 text-sidebar-muted-foreground" />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="order-last text-xs font-normal text-sidebar-muted-foreground">
                    {ko ? "연결" : "Linked"} · {label(source)}
                  </span>
                  <span className="line-clamp-2 text-sm leading-5 wrap-anywhere">
                    {source.title}
                  </span>
                </span>
              </TooltipTrigger>
              <TooltipPopup>{source.title}</TooltipPopup>
            </Tooltip>
          </div>
        ))}
      {editing && (
        <ShortcutDialog
          project={project}
          sources={sources}
          ko={ko}
          label={label}
          selected={selected}
          close={() => edit(false)}
          save={(ids) => {
            if (!writePosition(key, ids.size ? JSON.stringify([...ids]) : null)) return false;
            set(ids);
            edit(false);
            return true;
          }}
        />
      )}
    </>
  );
}

function ShortcutDialog({
  project,
  sources,
  ko,
  label,
  selected,
  close,
  save,
}: Pick<Props, "project" | "sources" | "ko"> & {
  label: (source: Source) => string;
  selected: Set<string>;
  close: () => void;
  save: (ids: Set<string>) => boolean;
}) {
  const [choice, choose] = useState(selected);
  const [failed, fail] = useState(false);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">
            {ko ? "프로젝트에 정리" : "Organize in project"} · {project.title}
          </DialogTitle>
          <DialogDescription>
            <span className="mb-2 block wrap-anywhere">{project.workspaceRoot}</span>
            {ko
              ? "같은 장비에서 프로젝트 없이 시작한 작업을 골라 이 기기에 바로가기를 저장해요. 선택을 풀어도 원본과 초안은 그대로 남아요."
              : "Link tasks started without a project on the same host. Shortcuts stay on this device. Removing them keeps originals and drafts intact."}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {sources.map((source) => (
            <label
              key={source.id}
              className="flex cursor-pointer items-center gap-2 rounded px-2 py-2 text-sm hover:bg-muted"
            >
              <Checkbox
                checked={choice.has(source.id)}
                onCheckedChange={(checked) => {
                  const next = new Set(choice);
                  if (checked) next.add(source.id);
                  else next.delete(source.id);
                  choose(next);
                }}
              />
              <span className="shrink-0 text-xs text-muted-foreground">{label(source)}</span>
              <span className="min-w-0 wrap-anywhere">{source.title}</span>
            </label>
          ))}
          {failed && (
            <p role="alert">
              {ko
                ? "기기에 저장하지 못했어요. 다시 시도해 주세요."
                : "Could not save on this device. Try again."}
            </p>
          )}
        </DialogPanel>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={close}>
            {ko ? "취소" : "Cancel"}
          </Button>
          <Button
            size="sm"
            onClick={() => {
              const ids = new Set(selected);
              for (const { id } of sources)
                if (choice.has(id)) ids.add(id);
                else ids.delete(id);
              if (!save(ids)) fail(true);
            }}
          >
            {ko ? "저장" : "Save"}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
