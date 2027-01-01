import { AuthOrchestrationReadScope, type MemoryReportDelivery } from "@ntpo/contracts";
import { presentMemoryReport } from "@ntpo/client-runtime/memory-presentation";
import { useGT } from "gt-react";
import { useNavigate } from "@tanstack/react-router";
import { useEnvironment } from "../../state/environments";
import { useEnvironmentScope } from "../../state/session";
import { Button } from "../ui/button";
import { useMemoryStatusLabel } from "./useMemoryStatusLabel";

export function MemoryReportControl({ report }: { report: MemoryReportDelivery }) {
  const gt = useGT();
  const statusLabel = useMemoryStatusLabel();
  const display = presentMemoryReport(report);
  const destination = display.reportTarget;
  const environment = useEnvironment(destination?.environmentId ?? null);
  const canRead = useEnvironmentScope(
    destination?.environmentId ?? null,
    AuthOrchestrationReadScope,
  );
  const navigate = useNavigate();
  return (
    <div>
      <p>{statusLabel(display.label)}</p>
      <p className="text-xs leading-normal text-muted-foreground/80">
        {gt("Automatic attempts: {attempts}", {
          attempts: display.automaticAttempts ?? gt("Unknown"),
        })}
      </p>
      {destination ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={!canRead || environment?.connection.phase !== "connected"}
          onClick={() =>
            void navigate({
              to: "/$environmentId/$threadId",
              params: { environmentId: destination.environmentId, threadId: destination.threadId },
              search: {},
              hash: "",
            })
          }
        >
          {gt("Open report")}
        </Button>
      ) : null}
    </div>
  );
}
