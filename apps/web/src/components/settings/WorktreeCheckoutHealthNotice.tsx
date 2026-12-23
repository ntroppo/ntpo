import { defenderExclusionCommand, type ServerWorktreeCheckoutHealth } from "@ntpo/contracts";
import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";

import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { Alert, AlertDescription, AlertTitle } from "../ui/alert";
import { Button } from "../ui/button";

export function worktreeCheckoutNeedsAttention(
  health: ServerWorktreeCheckoutHealth | undefined,
): health is ServerWorktreeCheckoutHealth {
  return (
    isNtpoFeatureEnabled("defenderNotice") &&
    (health?.defender === "scanning" || health?.defender === "unverified")
  );
}

export function WorktreeCheckoutHealthNotice({
  health,
  hostLabel,
}: {
  readonly health: ServerWorktreeCheckoutHealth | undefined;
  readonly hostLabel: string;
}) {
  const { copyToClipboard, isCopied } = useCopyToClipboard({ target: "command" });

  if (!worktreeCheckoutNeedsAttention(health)) return null;
  const command = defenderExclusionCommand(health.worktreesDirectory);
  return (
    <section className="mt-2">
      <Alert variant="warning">
        <AlertTitle>
          <div className="flex min-w-0 flex-1 items-center gap-2 py-2 text-sm font-medium">
            {health.defender === "scanning"
              ? "Microsoft Defender scans new worktrees"
              : "Microsoft Defender may scan new worktrees"}
          </div>
        </AlertTitle>
        <AlertDescription>
          <div className="flex flex-col gap-1.5 pt-1">
            <p>
              Real-time protection checks every file a new thread worktree writes, so worktrees on{" "}
              {hostLabel} check out slowly.
              {health.defender === "unverified"
                ? " ntpo could not read Defender's exclusions, which needs administrator rights."
                : null}{" "}
              To exclude ntpo's worktree folder, run this in an administrator PowerShell on{" "}
              {hostLabel}:
            </p>
            <code className="block select-text break-all">{command}</code>
            <p>
              Or create a Dev Drive in Windows Settings and set{" "}
              <b>Settings → Storage → Worktree location</b> to a folder on it. Defender scans a Dev
              Drive after files are written.
            </p>
            <div>
              <Button
                variant="outline"
                size="xs"
                onClick={() => copyToClipboard(command, undefined)}
              >
                {isCopied ? "Copied" : "Copy command"}
              </Button>
            </div>
          </div>
        </AlertDescription>
      </Alert>
    </section>
  );
}
