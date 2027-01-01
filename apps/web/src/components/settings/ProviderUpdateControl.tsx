import { useGT } from "gt-react";

import { CopyIcon } from "~/components/solar";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Spinner } from "../ui/spinner";
import { stackedThreadToast, toastManager } from "../ui/toast";

/** Updates in one press. The command appears only where ntpo cannot run it, or after it failed. */
export function ProviderUpdateControl({
  providerName,
  targetVersionLabel,
  updateCommand,
  isUpdating,
  hasFailed,
  onRun,
}: {
  readonly providerName: string;
  readonly targetVersionLabel: string | null;
  readonly updateCommand: string | null;
  readonly isUpdating: boolean;
  readonly hasFailed: boolean;
  readonly onRun: (() => void) | undefined;
}) {
  const gt = useGT();
  const { copyToClipboard } = useCopyToClipboard<{ providerName: string }>({
    onCopy: (copied) => {
      toastManager.add({
        type: "success",
        title: gt("{provider} update command copied", { provider: copied.providerName }),
        description: gt("Run it in a terminal when you are ready to update."),
      });
    },
    onError: (error, copied) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Could not copy {provider} update command", { provider: copied.providerName }),
          description: error.message,
        }),
      );
    },
  });
  const showCommand = updateCommand !== null && !isUpdating && (!onRun || hasFailed);

  return (
    <>
      {showCommand ? (
        <Popover>
          <PopoverTrigger
            render={
              <Button size="xs" variant="ghost-muted">
                {gt("Update it yourself")}
              </Button>
            }
          />
          <PopoverPopup side="bottom" align="end" width="md" aria-label={gt("Update it yourself")}>
            <div className="grid min-w-0 gap-2">
              <p className="text-xs text-muted-foreground">
                {gt("Run this command in a terminal.")}
              </p>
              <div className="flex min-w-0 items-center gap-1 rounded-md border border-border/70 bg-muted/40 py-0.5 pr-0.5 pl-2">
                <code className="min-w-0 flex-1 truncate font-mono text-2xs text-foreground">
                  {updateCommand}
                </code>
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  onClick={() => copyToClipboard(updateCommand, { providerName })}
                  aria-label={gt("Copy update command")}
                >
                  <CopyIcon className="size-3" />
                </Button>
              </div>
            </div>
          </PopoverPopup>
        </Popover>
      ) : null}
      {onRun || isUpdating ? (
        <Button
          size="xs"
          variant="outline"
          disabled={isUpdating}
          aria-label={
            isUpdating
              ? gt("Updating {name}", { name: providerName })
              : gt("Update {name}", { name: providerName })
          }
          onClick={onRun}
        >
          {isUpdating ? <Spinner /> : null}
          {isUpdating
            ? gt("Updating")
            : targetVersionLabel
              ? gt("Install {version}", { version: targetVersionLabel })
              : gt("Update")}
        </Button>
      ) : null}
    </>
  );
}
