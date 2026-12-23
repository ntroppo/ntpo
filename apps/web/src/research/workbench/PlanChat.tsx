import { scopedThreadKey, scopeThreadRef, scopeProjectRef } from "@ntpo/client-runtime/environment";
import { EnvironmentId, ProjectId } from "@ntpo/contracts";
import { useState } from "react";
import { composerDraftHasUserContent, useComposerDraftStore } from "~/composerDraftStore";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useScratchProject } from "~/hooks/useScratchProject";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { SparklesIcon } from "~/components/solar";
import { readProject } from "~/state/entities";
import { Button } from "~/components/ui/button";
import { MenuItem } from "~/components/ui/menu";
import { setWorkspaceView } from "../shell/workspaceView";
import { tr } from "./translations";
import type { Run } from "./client";

type ChatAction =
  | {
      quote: string;
      annotation: string;
      disabled?: boolean;
      transferred: () => void;
      project: string | null;
      environment: string | null;
    }
  | ({
      project: string;
      environment: string;
    } & (
      | { quote: string; closeMenu?: (() => void) | undefined }
      | {
          prepare: (start: (plan: string) => void) => void;
          disabled: boolean;
          confirmed: boolean;
          run: Run;
        }
    ));

export default function PlanChat(props: ChatAction) {
  const primary = usePrimaryEnvironmentId();
  const { openScratchProject, scratchWorkspaceRootFor } = useScratchProject();
  const create = useNewThreadHandler();
  const [busy, lock] = useState(false),
    [error, warn] = useState("");
  async function start(plan: string) {
    lock(true);
    warn("");
    try {
      const { project, environment } = props;
      let ref;
      if (project && environment) {
        ref = scopeProjectRef(EnvironmentId.make(environment), ProjectId.make(project));
        const target = readProject(ref);
        if (!target || target.archivedAt) throw Error("UNAVAILABLE");
      } else if (
        "annotation" in props &&
        !project &&
        !environment &&
        primary &&
        scratchWorkspaceRootFor(primary)
      ) {
        const scratch = await openScratchProject(primary, tr("대화 초안을 열 수 없어요."));
        if (!scratch || scratch.environmentId !== primary) throw Error("UNAVAILABLE");
        ref = scopeProjectRef(primary, scratch.id);
      } else {
        throw Error("UNAVAILABLE");
      }
      const prompt =
        "quote" in props
          ? (("annotation" in props && props.annotation.trim()) ||
              tr("이 부분의 의미와 근거를 설명해 주세요.")) +
            "\n\n" +
            props.quote
          : tr(
              "다음 실험 요청서를 검토하고 실행 절차를 제안해 주세요. 별도 승인 전에는 실행하지 마세요.",
            ) +
            "\n\n" +
            JSON.stringify(
              await props.run("plans.draft", { plan, confirmed: props.confirmed }),
              null,
              2,
            );
      const draft = await create(ref);
      if (!draft) throw Error("UNAVAILABLE");
      const store = useComposerDraftStore.getState();
      const session = store.getDraftSession(draft.draftId);
      if (
        !session ||
        session.environmentId !== ref.environmentId ||
        session.projectId !== ref.projectId ||
        session.promotedTo ||
        composerDraftHasUserContent(store.getComposerDraft(draft.draftId))
      )
        throw Error("UNAVAILABLE");
      store.setPrompt(draft.draftId, prompt);
      if ("annotation" in props) props.transferred();
      else if ("quote" in props) props.closeMenu?.();
      setWorkspaceView(scopedThreadKey(scopeThreadRef(ref.environmentId, draft.threadId)), "chat");
    } catch {
      warn(tr("대화 초안을 열 수 없어요. 프로젝트 연결과 근거 변경을 확인해 주세요."));
    } finally {
      lock(false);
    }
  }
  return (
    <>
      {"annotation" in props ? (
        <Button
          size="sm"
          aria-busy={busy}
          disabled={busy || props.disabled}
          onClick={() => void start("")}
        >
          <SparklesIcon aria-hidden />
          {tr("AI 대화로")}
        </Button>
      ) : "quote" in props && props.closeMenu ? (
        <MenuItem
          density="touch"
          disabled={busy}
          closeOnClick={false}
          onClick={() => void start("")}
        >
          {tr("AI에게 묻기")}
        </MenuItem>
      ) : (
        <Button
          size="sm"
          variant="outline"
          disabled={busy || ("disabled" in props && props.disabled)}
          onClick={() =>
            "quote" in props ? void start("") : props.prepare((id) => void start(id))
          }
        >
          {"quote" in props ? tr("AI에게 묻기") : tr("대화 초안으로 넘기기")}
        </Button>
      )}
      {error && (
        <p className="basis-full text-detail text-destructive-foreground" role="status">
          {error}
        </p>
      )}
    </>
  );
}
