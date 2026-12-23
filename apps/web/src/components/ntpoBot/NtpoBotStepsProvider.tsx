import { useAtomValue } from "@effect/atom-react";
import {
  createNtpoBotActivityStepsAtoms,
  EMPTY_NTPO_BOT_SOURCE_STEPS,
  ntpoBotActivityPlacement,
  ntpoBotActivityRowTurns,
  ntpoBotActivitySources,
  type NtpoBotActivitySource,
  type NtpoBotRow,
  type NtpoBotRowTurn,
} from "@ntpo/client-runtime/ntpoBot";
import type {
  EnvironmentId,
  OrchestrationV2ProjectedTurnItem,
  ScopedThreadRef,
} from "@ntpo/contracts";
import { Atom } from "effect/reactivity";
import { createContext, useContext, type ReactNode } from "react";

import { useServerConfigs } from "~/state/entities";
import { environmentThreadDetails } from "~/state/threads";
import { NtpoBotStepsContext } from "./NtpoBotStepsLine";

const activitySteps = createNtpoBotActivityStepsAtoms(environmentThreadDetails);
const NO_STEPS = Atom.make(EMPTY_NTPO_BOT_SOURCE_STEPS).pipe(
  Atom.withLabel("ntpo-bot-activity-steps:none"),
);

function useSourceSteps(ref: ScopedThreadRef | undefined) {
  return useAtomValue(ref === undefined ? NO_STEPS : activitySteps.stepsAtom(ref));
}

interface NtpoBotStepsSources {
  readonly sources: ReadonlyArray<NtpoBotActivitySource>;
  readonly rowTurns: ReadonlyMap<string, NtpoBotRowTurn>;
}

const NtpoBotStepsSourcesContext = createContext<NtpoBotStepsSources | null>(null);

/** Says which threads hold the steps of a chat's work; `NtpoBotStepsReader` below it reads them. */
export function NtpoBotStepsProvider({
  visibleTurnItems,
  environmentId,
  taskId = null,
  children,
}: {
  readonly visibleTurnItems: ReadonlyArray<OrchestrationV2ProjectedTurnItem>;
  /** The bot conversation's environment; null reads nothing. */
  readonly environmentId: EnvironmentId | null;
  /** The task whose own view this is; null for the main chat. */
  readonly taskId?: string | null;
  readonly children: ReactNode;
}) {
  const configs = useServerConfigs();
  // Every server that lists open asks also sends a thread's newest part only.
  const boundedSnapshots =
    environmentId !== null &&
    configs.get(environmentId)?.environment.capabilities.ntpoBotOpenAsks === true;
  const value: NtpoBotStepsSources = {
    sources: ntpoBotActivitySources({
      visibleTurnItems,
      botEnvironmentId: environmentId,
      taskId,
      boundedSnapshots,
    }),
    rowTurns: ntpoBotActivityRowTurns(visibleTurnItems),
  };
  return <NtpoBotStepsSourcesContext value={value}>{children}</NtpoBotStepsSourcesContext>;
}

/**
 * Places the steps among the rows. Reading a thread's steps keeps it loaded, so this goes only
 * around a conversation on screen, and `paused` lets go of it while something covers it.
 */
export function NtpoBotStepsReader({
  rows,
  paused = false,
  children,
}: {
  readonly rows: ReadonlyArray<NtpoBotRow>;
  readonly paused?: boolean;
  readonly children: ReactNode;
}) {
  const read = useContext(NtpoBotStepsSourcesContext);
  const local = read?.sources.find((source) => source.kind === "local");
  const refs = local?.kind === "local" ? local.refs : [];
  // A source holds one thread: the main chat's newest session or a task's worker.
  const steps = useSourceSteps(paused ? undefined : refs[0]);
  const placement =
    read === null || paused
      ? null
      : ntpoBotActivityPlacement({
          rows,
          sources: read.sources,
          steps: refs.length === 0 ? [] : [steps],
          rowTurns: read.rowTurns,
        });
  return <NtpoBotStepsContext value={placement}>{children}</NtpoBotStepsContext>;
}
