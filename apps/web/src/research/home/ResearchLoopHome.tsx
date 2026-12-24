import { useState, type ReactNode } from "react";
import type { ChatTask } from "./homeTasks";
import { chatLabels } from "./HomeOverview";
import { useNavigate } from "@tanstack/react-router";
import { openCommandPalette } from "~/commandPaletteBus";
import { Button } from "~/components/ui/button";
import { FileTextIcon, SearchIcon, TriangleAlertIcon } from "~/components/solar";
import { ProjectHome } from "./ProjectHome";
import { useResearchLocale } from "../i18n";
import type { HomeStudy } from "./useHomeStudies";
import { useLocalWatch } from "../workbench/useLocalWatch";
import { openReport as chooseReport } from "../workbench/openReport";
import { useUnifiedOrbits } from "./useUnifiedOrbits";

export function ResearchLoopHome({
  children,
  projectIntake,
  archive,
  scope,
  reset,
  loading,
  error,
  retry,
  chats,
  openChat,
  entries,
  checked,
  open,
  missing,
}: {
  children: ReactNode;
  projectIntake?: ReactNode;
  archive: boolean;
  scope: string | undefined;
  reset: () => void;
  loading: boolean;
  error: string | null;
  retry: () => void;
  chats: ChatTask[];
  openChat: (ref: ChatTask["ref"]) => void;
  entries: readonly HomeStudy[];
  checked: number | null;
  open: (row: HomeStudy, run: string | undefined, panel: "evidence" | "decisions") => void;
  missing: () => void;
}) {
  const navigate = useNavigate();
  const ko = useResearchLocale() === "ko";
  const [dismissedError, setDismissedError] = useState<string | null>(null);
  const watches = useLocalWatch();
  const orbits = useUnifiedOrbits(entries, checked, archive, !!scope);
  const landing = !archive && !scope;
  const openReport = () => void chooseReport(navigate);
  const reportButton = (
    <Button variant="ghost-muted" size="compact" className="h-8" onClick={openReport}>
      <FileTextIcon aria-hidden className="size-4" />
      <span className="text-sm">{ko ? "보고서 열기" : "Open report"}</span>
    </Button>
  );
  return (
    <section
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      aria-label="Research Loop"
      aria-busy={loading || undefined}
    >
      {error && dismissedError !== error && (
        <div
          role="alert"
          className="flex shrink-0 flex-wrap items-center gap-2 border-b border-warning/30 bg-warning/10 px-4 py-2 text-sm text-warning-foreground"
        >
          <TriangleAlertIcon aria-hidden className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">{error}</span>
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <Button
              size="compact"
              variant="outline"
              disabled={loading}
              onClick={() => {
                setDismissedError(null);
                retry();
              }}
            >
              {loading ? (ko ? "확인 중…" : "Checking…") : ko ? "다시 시도" : "Retry"}
            </Button>
            <Button
              size="compact"
              variant="ghost-muted"
              onClick={() => setDismissedError(error)}
            >
              {ko ? "닫기" : "Dismiss"}
            </Button>
          </div>
        </div>
      )}
      <ProjectHome
        resumeReport={
          landing
            ? (projectId) =>
                void navigate({
                  to: "/review/$projectId",
                  params: { projectId },
                  search: {},
                })
            : undefined
        }
        watches={watches}
        previewWatch={(projectId, fingerprint) =>
          void navigate({
            to: "/review/$projectId",
            params: { projectId },
            search: { intent: "watch", target: fingerprint },
          })
        }
        orbits={orbits}
        entries={entries}
        composer={archive ? null : children}
        shortcuts={
          !archive &&
          projectIntake && (
            <>
              {projectIntake}
              {reportButton}
            </>
          )
        }
        chats={chats.map((chat) => ({
          ...chat,
          statusLabel: chatLabels[chat.status][ko ? 0 : 1],
          open: () => openChat(chat.ref),
        }))}
        tools={
          <>
            {(scope || archive) && (
              <Button variant="ghost" size="compact" onClick={reset}>
                {scope} {ko ? "전체로 돌아가기" : "Show all"}
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label={ko ? "검색" : "Search"}
              onClick={() => openCommandPalette()}
            >
              <SearchIcon aria-hidden className="size-4" />
            </Button>
            {!archive && !projectIntake && reportButton}
          </>
        }
        emptyAction={
          <Button size="sm" variant="outline" onClick={scope || archive ? reset : openReport}>
            {scope || archive
              ? ko
                ? "전체로 돌아가기"
                : "Show all"
              : ko
                ? "보고서 열기"
                : "Open report"}
          </Button>
        }
        go={(o, target) => {
          const execution = o.execution;
          if (!execution) {
            void navigate({
              to: "/review/$projectId",
              params: { projectId: o.projectId },
              search: { target: JSON.stringify(target) },
            });
            return;
          }
          const row = entries.find(
            (r) =>
              r.project.id === o.projectId &&
              r.project.environmentId === execution.environmentId &&
              r.state.study?.studyId === execution.studyId,
          );
          if (row) open(row, execution.runId, target.panel === "run" ? "evidence" : "decisions");
          else missing();
        }}
      />
    </section>
  );
}
