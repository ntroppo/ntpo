import { useState } from "react";
import { useGT } from "gt-react";
import ntpoMark from "../../../../../assets/prod/logo.svg?url";
import { desktopVersionLabel } from "../desktopUpdate.logic";
import { CheckIcon, ChevronDownIcon, CopyIcon } from "../solar";
import { APP_VERSION } from "../../branding";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { InlineButton } from "../ui/button";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

export function AboutVersionTitle({ version }: { version?: string | undefined }) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const { copyToClipboard, isCopied } = useCopyToClipboard<void>({
    target: "version",
    onError: (error) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Could not copy version"),
          description: error.message,
        }),
      );
    },
  });

  if (version) {
    return (
      <span className="flex items-start gap-2.5">
        <img
          src={ntpoMark}
          width={24}
          height={24}
          alt=""
          draggable={false}
          className="mt-0.5 size-6 shrink-0 rounded-md"
        />
        <span className="flex flex-col items-start gap-1">
          <span>ntpo {desktopVersionLabel(version)}</span>
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-sm text-xs font-normal text-muted-foreground tabular-nums transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span className="[overflow-wrap:anywhere]">{gt("App version")}</span>
            <ChevronDownIcon
              aria-hidden
              className="size-3.5 shrink-0 motion-safe:transition-transform"
              style={{ transform: expanded ? "rotate(180deg)" : undefined }}
            />
          </button>
          {expanded ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    data-copied={isCopied || undefined}
                    aria-label={gt("Copy version") + " " + version}
                    className={
                      "inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-sm -mx-1 px-1 py-0.5 text-left font-mono text-2xs font-normal transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring " +
                      (isCopied ? "text-success-foreground" : "text-muted-foreground")
                    }
                    onClick={() => copyToClipboard(version, undefined)}
                  >
                    <span className="[overflow-wrap:anywhere]">{version}</span>
                    {isCopied ? (
                      <>
                        <CheckIcon
                          aria-hidden
                          className="size-3.5 shrink-0 text-success-foreground"
                        />
                        <span className="font-sans text-2xs font-medium text-success-foreground">
                          {gt("Copied")}
                        </span>
                      </>
                    ) : (
                      <CopyIcon aria-hidden className="size-3.5 shrink-0" />
                    )}
                  </button>
                }
              />
              <TooltipPopup>{isCopied ? gt("Copied") : gt("Copy version")}</TooltipPopup>
            </Tooltip>
          ) : null}
        </span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2">
      <img
        src={ntpoMark}
        width={20}
        height={20}
        alt=""
        draggable={false}
        className="size-5 shrink-0 rounded-sm"
      />
      <span>ntpo</span>
      <code className="text-2xs font-medium">
        <Tooltip>
          <TooltipTrigger
            render={
              <InlineButton
                tone="muted"
                className="cursor-pointer"
                aria-label={`Copy version ${APP_VERSION}`}
                onClick={() => copyToClipboard(APP_VERSION, undefined)}
              >
                {APP_VERSION}
              </InlineButton>
            }
          />
          <TooltipPopup>{gt("Copy version")}</TooltipPopup>
        </Tooltip>
      </code>
    </span>
  );
}
