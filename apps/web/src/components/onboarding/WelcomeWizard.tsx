import {
  AuthOrchestrationOperateScope,
  CommandId,
  DEFAULT_AGENT_SESSION_WINDOW_DAYS,
  type EnvironmentId,
  type ProjectId,
  type ScopedProjectRef,
} from "@ntpo/contracts";
import { scopeProjectRef } from "@ntpo/client-runtime/environment";
import { isAtomCommandInterrupted } from "@ntpo/client-runtime/state/runtime";
import { ArrowRightIcon } from "~/components/solar";
import { useEffect, useReducer, useRef, useState } from "react";
import { hasCloudPublicConfig } from "../../cloud/publicConfig";
import { completeOnboarding } from "../../onboarding/firstRun";
import {
  partitionOnboardingProjects,
  onboardingProjectKey,
  resolveOnboardingLandingProject,
  resolveOnboardingProjectId,
} from "../../onboarding/projectImport.logic";
import { newProjectId } from "../../lib/utils";
import { agentSessionImport } from "../../state/agentSessions";
import { readProjects, waitForProject } from "../../state/entities";
import { useEnvironments, usePrimaryEnvironment } from "../../state/environments";
import {
  isOnboardingEnvironmentAvailable,
  resolveOnboardingSetup,
  reduceOnboardingSelection,
} from "../../onboarding/targetEnvironment.logic";
import { useProjectScans } from "../../onboarding/useProjectScans";
import { projectEnvironment } from "../../state/projects";
import { MemoryGenerationSettings } from "../settings/MemoryGenerationSettings";
import { MemorySharingChoice } from "./MemorySharingChoice";
import { readEnvironmentScope, useEnvironmentsWithScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { ChatGptWelcomeCoordinator } from "../settings/ChatGptWelcomeCoordinator";
import { WelcomeIdentity } from "./WelcomeIdentity";
import { ImportCandidateList } from "./ImportCandidateList";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { WizardPanel, WizardPopup, WizardHeader } from "./OnboardingWizard";
import { Dialog } from "../ui/dialog";
import { toastManager } from "../ui/toast";
import { useGT } from "gt-react";
import { SkippedImportDetails } from "./SkippedImportDetails";
import { useResearchText } from "../../research/i18n";
import { OnboardingAgentActions } from "../../research/onboarding/OnboardingAgentActions";
import { ArrowLeftIcon } from "../solar";
import { useResearchLocale } from "../../research/i18n";
import { FirstAiChoice } from "./FirstAiChoice";
import { ConnectionStep } from "./WelcomeConnection";
import { ConnectedAgentsStep } from "./WelcomeAgents";
export { OnboardingCodexSetup, type OnboardingAgentDriver } from "./WelcomeAgents";
type WizardStep = "choose" | "connection" | "agents" | "memory" | "import";
const NO_ENVIRONMENTS: readonly EnvironmentId[] = [];

const SCAN_LIMIT_MESSAGE = "Scan limit reached. Some projects or conversations may be missing.";

export function WelcomeWizard({
  localAvailable,
  onDone,
  resumeEnvironmentId,
}: {
  readonly localAvailable: boolean;
  readonly resumeEnvironmentId?: EnvironmentId | undefined;
  readonly onDone: (projectRef?: ScopedProjectRef) => void | Promise<void>;
}) {
  const text = useResearchText();
  const [step, setStep] = useState<WizardStep>(
    resumeEnvironmentId ? "agents" : localAvailable ? "choose" : "connection",
  );
  const { environments: savedEnvironments } = useEnvironments();
  const environments = savedEnvironments.filter(isOnboardingEnvironmentAvailable);
  const [selection, changeSelection] = useReducer(reduceOnboardingSelection, null);
  const [autoSelectedComputers] = useState(() => new Set<EnvironmentId>());
  const [setupIds, setSetupIds] = useState<readonly EnvironmentId[]>(
    resumeEnvironmentId ? [resumeEnvironmentId] : [],
  );
  const [importSelection, setImportSelection] = useState<ImportSelection | null>(null);
  const [importWindowDays, setImportWindowDays] = useState(DEFAULT_AGENT_SESSION_WINDOW_DAYS);
  const [isImporting, setIsImporting] = useState(false);
  const finishingPromiseRef = useRef<Promise<boolean> | null>(null);
  const completionErrorToastIdRef = useRef<ReturnType<typeof toastManager.add> | null>(null);
  const primaryEnvironment = usePrimaryEnvironment();
  useEffect(() => {
    const newComputers = environments.filter(
      (environment) => !autoSelectedComputers.has(environment.environmentId),
    );
    if (newComputers.length === 0) return;
    for (const environment of newComputers) {
      autoSelectedComputers.add(environment.environmentId);
    }
    const enabledComputers = newComputers.filter((environment) => environment.entry.enabled);
    if (enabledComputers.length === 0) return;

    changeSelection({ type: "discovered", ids: enabledComputers.map((e) => e.environmentId) });
  }, [autoSelectedComputers, environments]);
  const selectedIds =
    selection ?? new Set(primaryEnvironment ? [primaryEnvironment.environmentId] : []);
  const scans = useProjectScans(step === "import" ? setupIds : NO_ENVIRONMENTS, importWindowDays);
  const isLoadingProjects =
    step === "import" &&
    scans.every((scan) => scan.data === null) &&
    scans.some((scan) => scan.isPending);
  const startSetup = (ids: readonly EnvironmentId[]) => {
    if (ids.length === 0) return;
    setSetupIds(ids);
    setStep("agents");
  };
  const ko = useResearchLocale() === "ko";
  const primary = primaryEnvironment?.connection.phase === "connected" ? primaryEnvironment : null;
  const simple = step === "choose" && primary !== null;
  const back =
    step === "import"
      ? "memory"
      : step === "memory"
        ? "agents"
        : step === "agents" && !resumeEnvironmentId
          ? "connection"
          : step === "connection" && localAvailable && primary
            ? "choose"
            : null;
  const finish = (
    projectRef?: ScopedProjectRef,
    importWarning?: string,
    importedThreadCount = 0,
    importDetails?: React.ReactNode,
  ) => {
    if (finishingPromiseRef.current !== null) return finishingPromiseRef.current;
    if (completionErrorToastIdRef.current !== null) {
      toastManager.close(completionErrorToastIdRef.current);
      completionErrorToastIdRef.current = null;
    }

    const completion = completeOnboarding()
      .then(async () => {
        if (completionErrorToastIdRef.current !== null) {
          toastManager.close(completionErrorToastIdRef.current);
          completionErrorToastIdRef.current = null;
        }
        await onDone(projectRef);
        if (importWarning) {
          toastManager.add({
            type: "warning",
            title: "Some history was not imported",
            description: importWarning,
            data: { expandableContent: importDetails },
            timeout: 0,
          });
        } else if (importedThreadCount > 0) {
          toastManager.add({
            type: "success",
            title: `Imported ${importedThreadCount} ${importedThreadCount === 1 ? "thread" : "threads"}`,
          });
        }
        return true;
      })
      .catch(() => {
        const errorToast = {
          type: "error",
          title: "Could not finish setup",
          description: "Your settings could not be saved. Try again.",
        } as const;
        if (completionErrorToastIdRef.current === null) {
          completionErrorToastIdRef.current = toastManager.add(errorToast);
        } else {
          toastManager.update(completionErrorToastIdRef.current, errorToast);
        }
        return false;
      })
      .finally(() => {
        if (finishingPromiseRef.current === completion) {
          finishingPromiseRef.current = null;
        }
      });
    finishingPromiseRef.current = completion;
    return completion;
  };

  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(_, event) => {
        event.cancel();
        if (event.reason === "close-press" && !isImporting) void finish();
      }}
    >
      <WizardPopup
        size={simple ? "default" : "wide"}
        bottomStickOnMobile={false}
        initialFocus={() => document.getElementById("onboarding-pairing-url") ?? true}
      >
        {step === "choose" && primary ? (
          <FirstAiChoice
            key={primary.environmentId}
            environmentId={primary.environmentId}
            label={primary.label}
            finish={() => void finish()}
            more={() => setStep("connection")}
          />
        ) : (
          <>
            <WizardHeader title={text.onboardingTitle} identity={<WelcomeIdentity />}>
              {back ? (
                <Button variant="ghost-muted" disabled={isImporting} onClick={() => setStep(back)}>
                  <ArrowLeftIcon className="size-4" />
                  {ko ? "뒤로" : "Back"}
                </Button>
              ) : null}
            </WizardHeader>
            <WizardPanel holdHeight={isLoadingProjects}>
              {step === "connection" || step === "choose" ? (
                <ConnectionStep
                  expandPairingInitially={!localAvailable && !hasCloudPublicConfig()}
                  selectedIds={selectedIds}
                  autoSelectedComputers={autoSelectedComputers}
                  onToggleEnvironment={(id, checked) =>
                    changeSelection({ type: "toggle", id, checked, fallback: selectedIds })
                  }
                  onContinue={() =>
                    startSetup(resolveOnboardingSetup(environments, selectedIds).environmentIds)
                  }
                  onPaired={(environmentId) => {
                    changeSelection({
                      type: "toggle",
                      id: environmentId,
                      checked: true,
                      fallback: selectedIds,
                    });
                  }}
                />
              ) : step === "agents" ? (
                <AgentsStep
                  environmentIds={setupIds}
                  onContinue={() => setStep("memory")}
                  onFinish={() => void finish()}
                />
              ) : step === "memory" ? (
                <MemoryStep environmentIds={setupIds} onContinue={() => setStep("import")} />
              ) : (
                <ImportStep
                  scans={scans}
                  windowDays={importWindowDays}
                  onWindowDaysChange={(days) => {
                    setImportWindowDays(days);
                    setImportSelection(null);
                  }}
                  importSelection={importSelection}
                  onImportSelectionChange={setImportSelection}
                  isImporting={isImporting}
                  setIsImporting={setIsImporting}
                  onDone={finish}
                />
              )}
            </WizardPanel>
          </>
        )}{" "}
      </WizardPopup>
      <ChatGptWelcomeCoordinator />
    </Dialog>
  );
}

function AgentsStep({
  environmentIds,
  onContinue,
  onFinish,
}: {
  readonly environmentIds: readonly EnvironmentId[];
  readonly onContinue: () => void;
  readonly onFinish: () => void;
}) {
  const { environments } = useEnvironments();
  const text = useResearchText();
  return (
    <StepShell title={text.onboardingAgentsTitle} description={text.onboardingAgentsHint}>
      <ScrollArea scrollFade className="mt-5 h-auto max-h-[min(32rem,55dvh)]">
        <div className="space-y-5 pr-3">
          {environmentIds.map((environmentId) => (
            <ConnectedAgentsStep
              key={environmentId}
              environmentId={environmentId}
              machineLabel={
                environments.find((environment) => environment.environmentId === environmentId)
                  ?.label ?? "Computer"
              }
            />
          ))}
        </div>
      </ScrollArea>
      <OnboardingAgentActions onContinue={onContinue} onFinish={onFinish} />
    </StepShell>
  );
}

function MemoryStep({
  environmentIds,
  onContinue,
}: {
  readonly environmentIds: readonly EnvironmentId[];
  readonly onContinue: () => void;
}) {
  const gt = useGT();
  const { environments } = useEnvironments();
  return (
    <StepShell
      title="Set up memory"
      description={gt(
        "ntpo can remember useful details from finished conversations. You can change these choices later in Settings > Memory.",
      )}
    >
      <ScrollArea scrollFade className="mt-5 h-auto max-h-[min(32rem,55dvh)]">
        <div className="space-y-5 pr-3">
          {environmentIds.map((environmentId) => (
            <div key={environmentId} className="space-y-2">
              <h3 className="text-sm font-medium">
                {environments.find((environment) => environment.environmentId === environmentId)
                  ?.label ?? "Computer"}
              </h3>
              <MemoryGenerationSettings environmentId={environmentId} hideModelWhenDisabled />
              <MemorySharingChoice environmentId={environmentId} />
            </div>
          ))}
        </div>
      </ScrollArea>
      <div className="mt-6 flex justify-end">
        <Button autoFocus onClick={onContinue}>
          Continue
          <ArrowRightIcon className="size-3.5" />
        </Button>
      </div>
    </StepShell>
  );
}

const IMPORT_PERMISSION_MESSAGE = "This connection cannot import projects or thread history.";

const IMPORT_WINDOW_OPTIONS = [
  { days: 30, label: "Last 30 days" },
  { days: 90, label: "Last 90 days" },
  { days: 365, label: "Last 12 months" },
  { days: 3650, label: "All time" },
] as const;

interface ImportSelection {
  readonly environmentIds: ReadonlySet<EnvironmentId>;
  readonly keys: ReadonlySet<string>;
}

function ImportStep({
  scans,
  windowDays,
  onWindowDaysChange,
  importSelection,
  onImportSelectionChange,
  isImporting,
  setIsImporting,
  onDone,
}: {
  readonly scans: ReturnType<typeof useProjectScans>;
  readonly windowDays: number;
  readonly onWindowDaysChange: (windowDays: number) => void;
  readonly importSelection: ImportSelection | null;
  readonly onImportSelectionChange: (next: ImportSelection) => void;
  readonly isImporting: boolean;
  readonly setIsImporting: (value: boolean) => void;
  readonly onDone: (
    projectRef?: ScopedProjectRef,
    importWarning?: string,
    importedThreadCount?: number,
    importDetails?: React.ReactNode,
  ) => Promise<boolean>;
}) {
  const gt = useGT();
  const { environments } = useEnvironments();
  const writableEnvironments = useEnvironmentsWithScope(scans, AuthOrchestrationOperateScope);
  const createProject = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const importThreads = useAtomCommand(agentSessionImport, { reportFailure: false });
  const importWarningRef = useRef("");
  const importDetailsRef = useRef<React.ReactNode>(null);
  const [progress, setProgress] = useState({ processed: 0, total: 0 });
  const importedThreadCountRef = useRef(0);
  const importedProjectsRef = useRef(new Map<string, ScopedProjectRef>());
  const projectsWithImportedHistoryRef = useRef(new Map<string, ScopedProjectRef>());
  const lastImportSelectionRef = useRef<ReadonlyArray<string>>([]);
  const projectAttemptsRef = useRef(
    new Map<string, { readonly projectId: ProjectId; readonly commandId: CommandId }>(),
  );
  const importGenerationRef = useRef(0);

  useEffect(() => {
    importGenerationRef.current += 1;
    return () => {
      importGenerationRef.current += 1;
    };
  }, []);

  const { available: candidates, recent } = partitionOnboardingProjects(
    scans.flatMap((scan) =>
      (scan.data?.candidates ?? []).map((candidate) => ({
        ...candidate,
        environmentId: scan.environmentId,
        key: onboardingProjectKey(scan.environmentId, candidate.path),
      })),
    ),
    undefined,
    windowDays,
  );
  const recentKeys = new Set(recent.map((candidate) => candidate.key));
  const windowLabel =
    IMPORT_WINDOW_OPTIONS.find((option) => option.days === windowDays)?.label ??
    `Last ${windowDays} days`;
  const selected = candidates.filter((candidate) =>
    importSelection?.environmentIds.has(candidate.environmentId)
      ? importSelection.keys.has(candidate.key)
      : recentKeys.has(candidate.key),
  );
  const selectedKeys = new Set(selected.map((candidate) => candidate.key));
  const setSelectedKeys = (keys: ReadonlySet<string>) =>
    onImportSelectionChange({
      environmentIds: new Set(
        scans.flatMap((scan) => (scan.data === null ? [] : [scan.environmentId])),
      ),
      keys,
    });

  const canImport = selected.every((candidate) =>
    writableEnvironments.has(candidate.environmentId),
  );
  const [importError, setImportError] = useState("");
  const visibleImportError = !canImport
    ? IMPORT_PERMISSION_MESSAGE
    : importError === IMPORT_PERMISSION_MESSAGE
      ? ""
      : importError;

  const finishAfterImport = () => {
    const projectRef = resolveOnboardingLandingProject(
      lastImportSelectionRef.current,
      projectsWithImportedHistoryRef.current,
      importedProjectsRef.current,
    );
    if (projectRef === undefined) {
      void onDone(
        undefined,
        importWarningRef.current,
        importedThreadCountRef.current,
        importDetailsRef.current,
      );
      return;
    }
    setIsImporting(true);
    const importGeneration = importGenerationRef.current;

    void waitForProject(projectRef)
      .then(
        () => projectRef,
        () => undefined,
      )
      .then(async (landing) => {
        if (importGeneration !== importGenerationRef.current) return;
        const completed = await onDone(
          landing,
          importWarningRef.current,
          importedThreadCountRef.current,
          importDetailsRef.current,
        );
        if (!completed) setIsImporting(false);
      });
  };

  const runImport = async (selection: typeof candidates) => {
    if (isImporting) return;
    const hasAccess = () =>
      selection.every((candidate) =>
        readEnvironmentScope(candidate.environmentId, AuthOrchestrationOperateScope),
      );
    const stopForDeniedAccess = () => {
      setIsImporting(false);
      setImportError(IMPORT_PERMISSION_MESSAGE);
    };
    if (!hasAccess()) {
      stopForDeniedAccess();
      return;
    }
    if (selection.length === 0) {
      void onDone();
      return;
    }
    setIsImporting(true);
    importWarningRef.current = "";
    importDetailsRef.current = null;
    importedThreadCountRef.current = 0;
    lastImportSelectionRef.current = selection.map((candidate) => candidate.key);
    const importGeneration = importGenerationRef.current;
    const importedProjects = importedProjectsRef.current;
    const projectAttempts = projectAttemptsRef.current;
    let importedProjectsCount =
      importedProjects.size > 0
        ? selection.filter((candidate) => importedProjects.has(candidate.key)).length
        : 0;
    let importedThreadCount = 0;
    let skippedThreadCount = 0;
    let omittedDetails = 0;
    const refreshEnvironments = new Set<EnvironmentId>();
    const skipped: Array<{ project: string; thread: string; reason: string }> = [];
    for (const [index, candidate] of selection.entries()) {
      setProgress({ processed: index, total: selection.length });
      const { environmentId } = candidate;
      if (
        importGeneration !== importGenerationRef.current ||
        importedProjects !== importedProjectsRef.current
      ) {
        return;
      }
      if (!hasAccess()) {
        stopForDeniedAccess();
        return;
      }
      if (importedProjects.has(candidate.key)) continue;
      let projectId = resolveOnboardingProjectId(readProjects(), environmentId, candidate);
      if (projectId === null) {
        let attempt = projectAttempts.get(candidate.key);
        if (attempt === undefined) {
          const nextProjectId = newProjectId();
          attempt = {
            projectId: nextProjectId,
            commandId: CommandId.make(`onboarding:project:create:${nextProjectId}`),
          };
          projectAttempts.set(candidate.key, attempt);
        }
        projectId = attempt.projectId;
        const result = await createProject({
          environmentId,
          input: {
            projectId,
            commandId: attempt.commandId,
            title: candidate.title,
            workspaceRoot: candidate.path,
            createWorkspaceRootIfMissing: false,
            defaultModelSelection: null,
          },
        });
        if (
          importGeneration !== importGenerationRef.current ||
          importedProjects !== importedProjectsRef.current
        ) {
          return;
        }
        if (result._tag !== "Success") {
          if (!isAtomCommandInterrupted(result)) {
            projectAttempts.delete(candidate.key);
            refreshEnvironments.add(environmentId);
          }
          continue;
        }
      }

      if (!hasAccess()) {
        stopForDeniedAccess();
        return;
      }
      const threadImportResult = await importThreads({
        environmentId,
        input: {
          projectId,
          expectedWorkspaceRoot: candidate.path,
          includePi: true,
          windowDays,
        },
      });
      if (
        importGeneration !== importGenerationRef.current ||
        importedProjects !== importedProjectsRef.current
      ) {
        return;
      }
      if (threadImportResult._tag === "Success") {
        importedThreadCount += threadImportResult.value.importedCount;
        skippedThreadCount += threadImportResult.value.skippedCount;
        omittedDetails += threadImportResult.value.skippedDetailsOmitted ?? 0;
        for (const entry of threadImportResult.value.skippedThreads ?? []) {
          skipped.push({ project: candidate.title, ...entry });
        }
        if (threadImportResult.value.importedCount > 0) {
          projectsWithImportedHistoryRef.current.set(
            candidate.key,
            scopeProjectRef(environmentId, projectId),
          );
        }
        if (threadImportResult.value.skippedCount === 0) {
          importedProjectsCount += 1;
          importedProjects.set(candidate.key, scopeProjectRef(environmentId, projectId));
        }
      } else if (!isAtomCommandInterrupted(threadImportResult)) {
        projectAttempts.delete(candidate.key);
        refreshEnvironments.add(environmentId);
      }
    }
    setProgress({ processed: selection.length, total: selection.length });
    for (const scan of scans) {
      if (refreshEnvironments.has(scan.environmentId)) scan.refresh();
    }
    setIsImporting(false);
    importedThreadCountRef.current = importedThreadCount;
    if (importedProjectsCount < selection.length) {
      if (importedThreadCount > 0 && skippedThreadCount > 0) {
        importWarningRef.current = `Imported ${importedThreadCount} ${importedThreadCount === 1 ? "thread" : "threads"}. ${skippedThreadCount} ${skippedThreadCount === 1 ? "thread" : "threads"} could not be imported.`;
      } else if (skippedThreadCount > 0) {
        importWarningRef.current = `${skippedThreadCount} ${skippedThreadCount === 1 ? "thread could" : "threads could"} not be imported.`;
      } else if (importedThreadCount > 0) {
        importWarningRef.current = `Imported ${importedThreadCount} ${importedThreadCount === 1 ? "thread" : "threads"}. Some thread history could not be imported.`;
      } else {
        importWarningRef.current = "Could not import thread history.";
      }
    }
    if (skipped.length > 0) {
      importDetailsRef.current = (
        <SkippedImportDetails skipped={skipped} omitted={omittedDetails} />
      );
    }
    finishAfterImport();
  };

  if (scans.every((scan) => scan.data === null) && scans.some((scan) => scan.isPending)) {
    return (
      <div className="flex h-full min-h-40 flex-col">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Your projects</h1>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 py-6">
          <Spinner size="lg" tone="muted" />
          <p className="text-center text-sm text-muted-foreground">
            Looking for projects from Claude Code and Codex…
          </p>
        </div>
        <div className="flex justify-end">
          <Button variant="ghost-muted" onClick={() => void onDone()}>
            Do not import projects
          </Button>
        </div>
      </div>
    );
  }

  return (
    <StepShell
      title="Import your projects"
      description="Import projects and conversations from Claude Code and Codex on your selected computers."
    >
      {candidates.length > 0 ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
          <span className="text-muted-foreground">Import conversations from</span>
          <Select
            value={String(windowDays)}
            onValueChange={(value) => {
              const days = Number(value);
              if (Number.isFinite(days)) onWindowDaysChange(days);
            }}
            disabled={isImporting}
          >
            <SelectTrigger size="sm" className="w-44" aria-label="Conversation import window">
              <SelectValue>{windowLabel}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {IMPORT_WINDOW_OPTIONS.map((option) => (
                <SelectItem key={option.days} value={String(option.days)}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
      ) : null}
      {candidates.length > 0 ? (
        <div className="mt-3 flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span role="status">
            {selected.length} of {candidates.length} selected
          </span>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="xs"
              disabled={isImporting || selected.length === candidates.length}
              onClick={() => setSelectedKeys(new Set(candidates.map((item) => item.key)))}
            >
              Select all
            </Button>
            <Button
              variant="ghost"
              size="xs"
              disabled={isImporting || selected.length === 0}
              onClick={() => setSelectedKeys(new Set())}
            >
              Select none
            </Button>
          </div>
        </div>
      ) : null}
      {importSelection === null && candidates.length > 0 && selected.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground" role="status">
          No conversations were found in this window. Choose a longer window or select projects
          manually.
        </p>
      ) : null}
      <ScrollArea scrollFade className="mt-2 h-auto max-h-80">
        <div className="space-y-5 pr-3">
          {scans.map((scan) => {
            const scanCandidates = candidates.filter(
              (candidate) => candidate.environmentId === scan.environmentId,
            );
            const label =
              environments.find((environment) => environment.environmentId === scan.environmentId)
                ?.label ?? "Computer";
            return (
              <fieldset
                key={scan.environmentId}
                className="min-w-0 space-y-0.5"
                disabled={isImporting}
              >
                {scans.length > 1 ? (
                  <legend className="mb-2 text-sm font-medium">{label}</legend>
                ) : null}
                {scan.isPending && scan.data === null ? (
                  <div className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
                    <Spinner size="md" />
                    Looking for projects…
                  </div>
                ) : scan.error !== null ? (
                  <div
                    role="alert"
                    className="flex items-center justify-between gap-3 text-sm text-muted-foreground"
                  >
                    <span>Could not check projects. {scan.error}</span>
                    <Button variant="ghost" size="sm" onClick={scan.refresh}>
                      Retry
                    </Button>
                  </div>
                ) : scanCandidates.length === 0 ? (
                  <p className="py-2 text-sm text-muted-foreground">
                    No existing Claude Code or Codex projects found.
                  </p>
                ) : null}
                {scan.data?.truncated ? (
                  <p className="text-xs text-muted-foreground" role="status">
                    {SCAN_LIMIT_MESSAGE}
                  </p>
                ) : null}
                <ImportCandidateList
                  candidates={scanCandidates}
                  selectedKeys={selectedKeys}
                  onSelectionChange={setSelectedKeys}
                />
              </fieldset>
            );
          })}
        </div>
      </ScrollArea>
      {visibleImportError ? (
        <p className="mt-3 text-sm text-destructive">{visibleImportError}</p>
      ) : null}
      <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
        <Button variant="ghost-muted" disabled={isImporting} onClick={finishAfterImport}>
          Do not import projects
        </Button>
        <Button
          autoFocus
          disabled={!canImport || isImporting || selected.length === 0}
          onClick={() => void runImport(selected)}
        >
          {isImporting
            ? gt("Importing… {processed} of {total} projects processed", {
                processed: progress.processed,
                total: progress.total,
              })
            : `Import ${selected.length} ${selected.length === 1 ? "project" : "projects"}`}
        </Button>
      </div>
    </StepShell>
  );
}

function StepShell({
  title,
  description,
  children,
}: {
  readonly title: string;
  readonly description?: string;
  readonly children?: React.ReactNode;
}) {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
      {description ? (
        <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">{description}</p>
      ) : null}
      {children}
    </>
  );
}
