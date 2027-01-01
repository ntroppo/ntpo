import type { EnvironmentId } from "@ntpo/contracts";
import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@ntpo/client-runtime/state/runtime";
import { useGT } from "gt-react";
import { useState } from "react";

import { environmentAtomList, environmentIdsKey } from "../../state/environmentAtomList";
import { useEnvironments } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "../ui/alert";
import { Button } from "../ui/button";
import { WorkspacePageContainer } from "../WorkspacePageContainer";

const configsAtom = environmentAtomList(
  "web-automation-hold-configs",
  serverEnvironment.configValueAtom,
);

export function AutomationHoldNotices() {
  const { environments } = useEnvironments();
  const configs = useAtomValue(
    configsAtom(environmentIdsKey(environments.map(({ environmentId }) => environmentId))),
  );
  const held = environments.filter((_, index) => configs[index]?.automationHold);
  if (held.length === 0) return null;
  return (
    <WorkspacePageContainer className="flex-none gap-2 pb-0">
      {held.map((environment) => (
        <AutomationHoldNotice
          key={environment.environmentId}
          environmentId={environment.environmentId}
          label={environment.label}
        />
      ))}
    </WorkspacePageContainer>
  );
}

function AutomationHoldNotice({
  environmentId,
  label,
}: {
  readonly environmentId: EnvironmentId;
  readonly label: string;
}) {
  const gt = useGT();
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const allowed = useAtomValue(serverEnvironment.resumeAutomation.permissionAtom(environmentId));
  const resume = useAtomCommand(serverEnvironment.resumeAutomation);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!config?.automationHold) return null;

  const onResume = async () => {
    setPending(true);
    setError(null);
    const result = await resume({ environmentId, input: {} });
    setPending(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      setError(String(squashAtomCommandFailure(result)));
    }
  };

  return (
    <Alert variant="warning">
      <AlertTitle>{gt("Automation is paused on {environment}", { environment: label })}</AlertTitle>
      <AlertDescription>
        <p>
          {gt(
            "This app started with a copy of ntpo's data, so scheduled tasks, channel bots, goals and Fleet work, and hub and remote links would also run here. They stay paused until you resume them, so nothing runs twice while ntpo keeps running them.",
          )}
        </p>
        {allowed ? null : (
          <p>{gt("Resuming needs permission to change this environment's settings.")}</p>
        )}
        {error === null ? null : <p className="text-destructive-foreground">{error}</p>}
      </AlertDescription>
      <AlertAction>
        <Button
          size="xs"
          variant="outline"
          disabled={!allowed || pending}
          onClick={() => void onResume()}
        >
          {gt("Resume automation on this app")}
        </Button>
      </AlertAction>
    </Alert>
  );
}
