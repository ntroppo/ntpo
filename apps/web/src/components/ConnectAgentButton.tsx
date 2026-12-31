import type { EnvironmentId } from "@ntpo/contracts";
import { Link } from "@tanstack/react-router";

import { Button } from "./ui/button";

/** Stands where a machine's agents would be while none is signed in there. */
export function ConnectAgentButton({
  environmentId,
  ko,
}: {
  readonly environmentId: EnvironmentId;
  readonly ko: boolean;
}) {
  return (
    <Button
      size="compact"
      variant="outline"
      render={<Link to="/settings/providers" search={{ machine: environmentId }} />}
    >
      {ko ? "에이전트 연결" : "Connect an agent"}
    </Button>
  );
}
