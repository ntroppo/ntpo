import { useAtomValue } from "@effect/atom-react";
import {
  formatHealthDuration,
  presentHostStorage,
} from "@ntpo/client-runtime/state/fleet-host-health";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@ntpo/client-runtime/state/runtime";
import type { EnvironmentId } from "@ntpo/contracts";
import { RegistryContext } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { useContext, useState } from "react";

import { environmentCatalog } from "~/connection/catalog";
import { useResearchLocale } from "~/research/i18n";
import { useNowWhile } from "~/hooks/useNowWhile";
import { useEnvironment } from "~/state/environments";
import { hostStatusAtom } from "~/state/hostStatus";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { validateMemorySettingsSearch } from "../settings/MemorySettings.logic";
import { compactionResultKo, durationKo } from "./fleetAlertsKo";
import type { FleetAlertActionKind } from "./fleetTelemetry";

const LABEL_EN: Record<FleetAlertActionKind, string> = {
  retry: "Retry",
  compact: "Compact",
  clean_up: "Clean up",
  memory_settings: "Memory settings",
  storage: "Free up space",
  cloud_machines: "Cloud machines",
};
const LABEL_KO: Record<FleetAlertActionKind, string> = {
  retry: "다시 시도",
  compact: "기록 정리",
  clean_up: "정리",
  memory_settings: "메모리 설정",
  storage: "공간 확보",
  cloud_machines: "클라우드 머신",
};

function useLabels() {
  const ko = useResearchLocale() === "ko";
  return { ko, LABEL: ko ? LABEL_KO : LABEL_EN };
}

const failureText = (failure: unknown) =>
  failure instanceof Error && failure.message.length > 0 ? failure.message : String(failure);

/** Reads the machine again now, so the alert reflects what the action changed. */
function useRefreshHostStatus() {
  const registry = useContext(RegistryContext);
  return (environmentId: EnvironmentId) => {
    registry.refresh(hostStatusAtom(environmentId, { local: true }));
    registry.refresh(hostStatusAtom(environmentId));
  };
}

/**
 * The one action an alert offers. While it runs it shows elapsed time; its result or failure
 * stays next to the alert, and the next host reading replaces both.
 */
export function FleetAlertAction(props: {
  readonly kind: FleetAlertActionKind;
  readonly environmentId: EnvironmentId;
  readonly label: string;
}) {
  const { ko, LABEL } = useLabels();
  if (props.kind === "memory_settings") {
    return (
      <Button
        size="micro"
        variant="ghost-muted"
        render={<Link to="/settings/memory" search={validateMemorySettingsSearch({})} />}
      >
        {LABEL.memory_settings}
      </Button>
    );
  }
  if (props.kind === "cloud_machines") {
    return (
      <Button
        size="micro"
        variant="ghost-muted"
        aria-label={
          ko
            ? props.label + "을(를) 멈추러 클라우드 머신으로"
            : "Cloud machines, to stop " + props.label
        }
        render={<Link to="/settings/connections" />}
      >
        {LABEL.cloud_machines}
      </Button>
    );
  }
  if (props.kind === "retry") return <RetryAction {...props} />;
  if (props.kind === "storage") return <StorageAction {...props} />;
  return <MaintenanceAction {...props} kind={props.kind} />;
}

function StorageAction(props: { readonly environmentId: EnvironmentId; readonly label: string }) {
  const { ko, LABEL } = useLabels();
  const environment = useEnvironment(props.environmentId);
  // Settings > Storage shows nothing for a server that predates the storage scan.
  if (environment?.serverConfig?.environment.capabilities.storageUsage !== true) return null;
  return (
    <Button
      size="micro"
      variant="ghost-muted"
      aria-label={ko ? props.label + " 공간 확보" : "Free up space on " + props.label}
      render={<Link to="/settings/storage" search={{ machine: props.environmentId }} />}
    >
      {LABEL.storage}
    </Button>
  );
}

function RetryAction(props: { readonly environmentId: EnvironmentId; readonly label: string }) {
  const { ko, LABEL } = useLabels();
  const retry = useAtomCommand(environmentCatalog.retryNow);
  return (
    <Button
      size="micro"
      variant="ghost-muted"
      aria-label={ko ? props.label + " 다시 연결" : "Retry connecting to " + props.label}
      onClick={() => void retry(props.environmentId)}
    >
      {LABEL.retry}
    </Button>
  );
}

function MaintenanceAction(props: {
  readonly kind: "compact" | "clean_up";
  readonly environmentId: EnvironmentId;
  readonly label: string;
}) {
  const { ko, LABEL } = useLabels();
  const command =
    props.kind === "compact"
      ? serverEnvironment.compactStorage
      : serverEnvironment.cleanUpStrayProcesses;
  const allowed = useAtomValue(command.permissionAtom(props.environmentId));
  const compact = useAtomCommand(serverEnvironment.compactStorage, { reportFailure: false });
  const cleanUp = useAtomCommand(serverEnvironment.cleanUpStrayProcesses, { reportFailure: false });
  const refresh = useRefreshHostStatus();
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [outcome, setOutcome] = useState<{
    readonly text: string;
    readonly failed: boolean;
  } | null>(null);
  const now = useNowWhile(startedAt !== null);
  if (!allowed) return null;

  const run = async () => {
    setOutcome(null);
    setStartedAt(Date.now());
    const target = { environmentId: props.environmentId, input: {} };
    if (props.kind === "compact") {
      const result = await compact(target);
      if (result._tag === "Success") {
        setOutcome({
          text: ko
            ? (compactionResultKo(result.value) ?? "정리했어요")
            : (presentHostStorage(result.value, Date.now()).lastResult ?? "Compacted"),
          failed: false,
        });
      } else if (!isAtomCommandInterrupted(result)) {
        setOutcome({ text: failureText(squashAtomCommandFailure(result)), failed: true });
      }
    } else {
      const result = await cleanUp(target);
      if (result._tag === "Success") {
        const { stopped, forced, failed } = result.value;
        setOutcome({
          text: ko
            ? stopped +
              "개를 멈췄어요" +
              (forced > 0 ? " (강제 종료 " + forced + "개)" : "") +
              (failed.length > 0 ? ". " + failed.length + "개는 멈추지 못했어요" : "")
            : "Stopped " +
              stopped +
              (forced > 0 ? " (" + forced + " forced)" : "") +
              (failed.length > 0 ? "; " + failed.length + " could not be stopped" : ""),
          failed: failed.length > 0,
        });
      } else if (!isAtomCommandInterrupted(result)) {
        setOutcome({ text: failureText(squashAtomCommandFailure(result)), failed: true });
      }
    }
    setStartedAt(null);
    refresh(props.environmentId);
  };

  if (startedAt !== null) {
    return (
      <span
        role="status"
        className="shrink-0 font-mono text-2xs text-muted-foreground tabular-nums"
      >
        {ko
          ? (props.kind === "compact" ? "기록 정리 중 · " : "정리 중 · ") +
            durationKo(now - startedAt)
          : (props.kind === "compact" ? "Compacting · " : "Stopping · ") +
            formatHealthDuration(now - startedAt)}
      </span>
    );
  }
  return (
    <>
      {outcome === null ? null : (
        <Tooltip>
          <TooltipTrigger
            render={
              <span
                role="status"
                tabIndex={0}
                className={
                  outcome.failed
                    ? "min-w-0 max-w-40 truncate text-2xs text-destructive-foreground outline-hidden"
                    : "min-w-0 max-w-40 truncate text-2xs text-muted-foreground outline-hidden"
                }
              />
            }
          >
            {outcome.text}
          </TooltipTrigger>
          <TooltipPopup side="top">{outcome.text}</TooltipPopup>
        </Tooltip>
      )}
      <Button
        size="micro"
        variant="ghost-muted"
        aria-label={
          ko ? props.label + " " + LABEL[props.kind] : LABEL[props.kind] + " on " + props.label
        }
        onClick={() => void run()}
      >
        {outcome?.failed ? LABEL.retry : LABEL[props.kind]}
      </Button>
    </>
  );
}
