import { scopeProjectRef } from "@ntpo/client-runtime/environment";
import type { ProjectId, ResearchStudyState, ScopedThreadRef } from "@ntpo/contracts";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { useProjects, useProject } from "~/state/entities";
import { useRightPanelStore } from "~/rightPanelStore";
import { useResearchLocale } from "../i18n";
import { listHandovers, readHandover, saveHandover } from "../intake/files";
import { snapshot, restoreSnapshot } from "./snapshots";
import { initialSetup } from "./setupDraft";

export function StudyFiles({
  thread,
  projectId,
  state,
  draft,
  restore,
}: {
  thread: ScopedThreadRef;
  projectId: ProjectId;
  state: ResearchStudyState;
  draft: typeof initialSetup;
  restore: (values: typeof initialSetup) => void;
}) {
  const project = useProject(scopeProjectRef(thread.environmentId, projectId));
  const projects = useProjects().filter(
    (p) =>
      p.environmentId === thread.environmentId &&
      !p.isScratch &&
      p.archivedAt == null &&
      p.id !== projectId,
  );
  const [destination, choose] = useState("");
  const ko = useResearchLocale() === "ko";
  const [saved, list] = useState<string[]>([]);
  const [msg, tell] = useState("");
  const [preview, display] = useState<{ text: string; source: string | null } | null>(null);
  const [busy, wait] = useState(false);
  if (!project) return <p>{ko ? "프로젝트 폴더를 확인해 주세요." : "Check the project folder."}</p>;
  const folder = { environmentId: project.environmentId, cwd: project.workspaceRoot };
  const target = destination ? projects.find((p) => p.id === destination) : project;
  const task = async (fn: () => Promise<void>) => {
    if (busy) return;
    wait(true);
    tell("");
    try {
      await fn();
    } catch {
      tell(
        ko
          ? "스냅샷을 처리하지 못했어요. 폴더 권한과 파일 형식을 확인해 주세요."
          : "Check folder access and snapshot format.",
      );
    }
    wait(false);
  };
  const summary = preview ? restoreSnapshot(preview.text) : null;
  const dirty = Object.keys(initialSetup).some(
    (k) =>
      k !== "showForm" && draft[k as keyof typeof draft] !== initialSetup[k as keyof typeof draft],
  );
  const open = (tab: "files" | "diff" | "pull-requests") =>
    useRightPanelStore.getState().open(thread, tab);
  const remote = project.repositoryIdentity?.locator.remoteUrl;
  const github =
    remote &&
    /^(?:https:\/\/github\.com\/|git@github\.com:)[a-z0-9._-]+\/[a-z0-9._-]+\/?$/i.test(remote);
  return (
    <div className="space-y-3 border-t border-border/70 pt-4 text-sm">
      <p className="break-all">{folder.cwd}/.ntpo/research/snapshots/</p>
      <p className="text-muted-foreground">
        {ko
          ? "질문·가설·지표·기록과 측정값을 새 파일로 저장해요. 폴더 접근자도 읽을 수 있으니 개인 메모와 Git 추적 여부를 확인해 주세요."
          : "Saves the question, hypothesis, metric, notes and measurements in a new file. Review private notes, folder access and Git tracking."}
      </p>
      <div className="flex flex-wrap gap-2">
        {state.study && (
          <Button
            size="compact"
            variant="outline"
            disabled={busy}
            onClick={() =>
              void task(async () => {
                choose("");
                display({ source: null, text: snapshot(state) });
              })
            }
          >
            {ko ? "저장 전 미리보기" : "Preview snapshot"}
          </Button>
        )}
        <Button
          size="compact"
          variant="outline"
          disabled={busy}
          onClick={() =>
            void task(async () => {
              list([]);
              display(null);
              const files = await listHandovers(folder, "snapshots");
              list(files);
              if (!files.length) tell(ko ? "저장한 파일이 없어요." : "No saved files.");
            })
          }
        >
          {ko ? "저장 목록" : "Saved snapshots"}
        </Button>
        <Button size="compact" variant="ghost-muted" onClick={() => open("files")}>
          {ko ? "파일 열기" : "Files"}
        </Button>
        {project.repositoryIdentity && (
          <Button size="compact" variant="ghost-muted" onClick={() => open("diff")}>
            {ko ? "Git 변경 확인" : "Git changes"}
          </Button>
        )}
        {github && (
          <Button size="compact" variant="ghost-muted" onClick={() => open("pull-requests")}>
            GitHub PR
          </Button>
        )}
      </div>
      {saved.length > 0 && (
        <div className="grid max-h-40 gap-1 overflow-auto">
          {saved.map((name) => (
            <Button
              key={name}
              size="compact"
              variant="ghost-muted"
              className="min-w-0 justify-start"
              disabled={busy}
              onClick={() =>
                void task(async () => {
                  display(null);
                  const text = await readHandover(folder, name, "snapshots");
                  restoreSnapshot(text);
                  display({ text, source: name });
                })
              }
            >
              <span className="truncate">
                {name.slice(0, 10)} · {name.slice(11, 13)}:{name.slice(13, 15)}:{name.slice(15, 17)}{" "}
                · {name.slice(18, 26)}
              </span>
            </Button>
          ))}
        </div>
      )}
      {preview && (
        <>
          {summary && (
            <div className="space-y-1 rounded bg-muted p-3">
              <div className="text-muted-foreground">{summary.question}</div>
              <p className="font-medium">{summary.hypothesis}</p>
              <p>
                {summary.metric} · {summary.metricUnit} ·{" "}
                {summary.metricDirection === "higher_is_better"
                  ? ko
                    ? "높을수록 좋음"
                    : "Higher is better"
                  : ko
                    ? "낮을수록 좋음"
                    : "Lower is better"}
              </p>
            </div>
          )}
          <section>
            <h3 className="font-medium">
              {ko ? "파일 원문과 전체 근거" : "Full text and evidence"}
            </h3>
            <pre className="max-h-60 overflow-auto rounded-md bg-muted p-3 whitespace-pre-wrap wrap-anywhere">
              {preview.text}
            </pre>
          </section>
          {preview.source === null ? (
            <>
              {projects.length > 0 && (
                <div className="space-y-2">
                  <ChoiceSelect
                    aria-label={ko ? "사본 저장 위치" : "Copy destination"}
                    value={destination}
                    disabled={busy}
                    options={[
                      { value: "", label: ko ? "이 프로젝트" : "This project" },
                      ...projects.map((p) => ({
                        value: String(p.id),
                        label: p.title + " · " + p.workspaceRoot,
                      })),
                    ]}
                    onValueChange={choose}
                  />
                  {destination && target && (
                    <p className="break-all">
                      {ko ? "복사할 폴더" : "Copy to"} · {target.workspaceRoot}
                      /.ntpo/research/snapshots/
                    </p>
                  )}
                  {destination && (
                    <p>
                      {ko
                        ? "기록 사본만 저장해요. 대상 폴더 접근자에게도 보여요. 기존 대화와 실행은 원래 위치에 남아요."
                        : "Anyone with folder access can read this copy. Chats and runs stay in their original project."}
                    </p>
                  )}
                </div>
              )}
              <Button
                size="compact"
                disabled={busy}
                onClick={() =>
                  void task(async () => {
                    if (new TextEncoder().encode(preview.text).length > 2 * 1024 * 1024)
                      throw new Error("Too large");
                    if (!target) throw new Error("Destination unavailable");
                    const path = await saveHandover(
                      { environmentId: target.environmentId, cwd: target.workspaceRoot },
                      preview.text,
                      "snapshots",
                    );
                    if (!path) throw new Error("Save failed");
                    display(null);
                    list([]);
                    choose("");
                    tell((ko ? "저장됨 · " : "Saved · ") + target.workspaceRoot + "/" + path);
                  })
                }
              >
                {destination
                  ? ko
                    ? "다른 프로젝트에 사본 저장"
                    : "Save a copy in another project"
                  : ko
                    ? "새 스냅샷 저장"
                    : "Save new snapshot"}
              </Button>
              <Button
                size="compact"
                variant="ghost-muted"
                disabled={busy}
                onClick={() => {
                  choose("");
                  display(null);
                }}
              >
                {ko ? "취소" : "Cancel"}
              </Button>
            </>
          ) : (
            <>
              <p>
                {ko
                  ? "질문, 가설, 지표와 저장된 작업 환경 및 반복 횟수를 가져와요. 실행 명령과 장비는 직접 설정해 주세요."
                  : "Imports the question, hypothesis, metric and any saved workspace mode and sample count. Choose commands and targets yourself."}
              </p>
              <Button
                size="compact"
                disabled={busy || dirty}
                onClick={() => restore(restoreSnapshot(preview.text))}
              >
                {ko ? "새 연구 초안으로 열기" : "Open as new study draft"}
              </Button>
              {dirty && (
                <p>
                  {ko
                    ? "이 대화에 작성 중인 연구가 있어요. 새 대화에서 열어 주세요."
                    : "A draft already exists. Use a new thread."}
                </p>
              )}
            </>
          )}
        </>
      )}
      {msg && (
        <p role="status" className="break-all">
          {msg}
        </p>
      )}
      <p className="text-muted-foreground">
        {ko
          ? "로컬 폴더만으로 연구할 수 있어요. GitHub를 연결하면 변경 이력을 함께 검토할 수 있어요. 자동 업로드는 하지 않아요."
          : "Local folders work independently. GitHub is optional for shared reviews. Nothing uploads automatically."}
      </p>
    </div>
  );
}
