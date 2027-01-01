import { useAtomValue } from "@effect/atom-react";
import { isSourceControlProviderOffered } from "@ntpo/client-runtime/operations/projects";
import type { SourceControlDiscoveryResult } from "@ntpo/contracts";
import { useGT } from "gt-react";
import type { ReactNode } from "react";

import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { RefreshIcon } from "~/components/ui/refresh-icon";
import { useLiveRefresh } from "../../hooks/useLiveRefresh";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { sourceControlEnvironment } from "../../state/sourceControl";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../ui/empty";
import { Skeleton } from "../ui/skeleton";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ProjectDefaultsSettings } from "./ProjectDefaultsSettings";
import { isSourceControlHostShown } from "./sourceControlDiscovery.logic";
import { SourceControlGitRow } from "./SourceControlGitRow";
import { SourceControlProviderRow } from "./SourceControlProviderRow";
import { SourceControlWritingSettingsSection } from "./SourceControlWritingSettings";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingsPageContainer, SettingsSection } from "./settingsLayout";
import { searchableSetting } from "./settingsSearch";

const EMPTY_DISCOVERY_RESULT: SourceControlDiscoveryResult = {
  versionControlSystems: [],
  sourceControlProviders: [],
};

const SOURCE_CONTROL_SKELETON_ROWS = ["primary", "secondary"] as const;

function SourceControlSectionSkeleton({
  title,
  headerAction,
}: {
  readonly title: string;
  readonly headerAction?: ReactNode;
}) {
  return (
    <SettingsSection title={title} headerAction={headerAction}>
      {SOURCE_CONTROL_SKELETON_ROWS.map((row) => (
        <div key={row} className="first:rounded-t-xl last:rounded-b-xl px-3 py-3 sm:px-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-center gap-2">
                <span className="relative inline-flex size-5 shrink-0 items-center justify-center">
                  <Skeleton className="size-4.5" />
                  <Skeleton
                    shape="pill"
                    className="pointer-events-none absolute -left-0.5 -top-0.5 size-2"
                    aria-hidden
                  />
                </span>
                <Skeleton shape="pill" className="h-4 w-28" />
                <Skeleton shape="pill" className="h-5 w-14" />
              </div>
              <Skeleton shape="pill" className="h-3 w-full max-w-xs" />
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Skeleton className="size-7" />
              <Skeleton shape="pill" className="h-5 w-9" />
            </div>
          </div>
        </div>
      ))}
    </SettingsSection>
  );
}

function EmptySourceControlDiscovery({
  error,
  isPending,
  onScan,
}: {
  readonly error: string | null;
  readonly isPending: boolean;
  readonly onScan: () => void;
}) {
  const gt = useGT();
  const hasError = error !== null;

  return (
    <SettingsSection id={searchableSetting("source-control").id} title={gt("Server environment")}>
      <Empty>
        <EmptyMedia variant="icon">
          <PullRequestGlyph.pullRequest />
        </EmptyMedia>
        <EmptyHeader>
          <EmptyTitle>
            {hasError ? gt("Could not scan the server environment") : gt("Nothing detected yet")}
          </EmptyTitle>
          <EmptyDescription>
            {hasError
              ? error
              : gt(
                  "Install Git on the server, add optional hosting integrations or credentials your workspace needs, then rescan.",
                )}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button size="sm" variant="outline" onClick={onScan} disabled={isPending}>
            <RefreshIcon size="sm" refreshing={isPending} />
            {gt("Scan")}
          </Button>
        </EmptyContent>
      </Empty>
    </SettingsSection>
  );
}

export function SourceControlSettingsPanel() {
  const gt = useGT();
  const { scope, environment, connectedEnvironments } = useSettingsScope();

  const environmentId =
    environment?.connection.phase === "connected" ? environment.environmentId : null;
  const aggregate = scope.environmentIds.length !== 1 && connectedEnvironments.length > 1;
  const environmentSuffix = aggregate && environment ? ` · ${environment.label}` : "";
  const discovery = useEnvironmentQuery(
    environmentId === null
      ? null
      : sourceControlEnvironment.discovery({
          environmentId,
          input: {},
        }),
  );
  const result = discovery.data ?? EMPTY_DISCOVERY_RESULT;
  const versionControlSystems = result.versionControlSystems.filter(
    (item) => item.implemented && item.kind === "git",
  );
  const sourceControlProviders = result.sourceControlProviders.filter(isSourceControlHostShown);
  const hasDiscoveryItems = versionControlSystems.length + sourceControlProviders.length > 0;
  const isInitialScanPending = discovery.isPending && discovery.data === null;
  const handleScan = () => {
    discovery.refresh();
  };
  useLiveRefresh(
    () => {
      if (!discovery.isPending) discovery.refresh();
    },
    {
      enabled: environmentId !== null,
      key: `source-control-discovery:${environmentId}`,
      intervalMs: null,
    },
  );
  const offerSettings = environment?.serverConfig?.settings;
  // An older server drops the patch, so its switches stay on and disabled.
  const offeredSupported =
    environment?.serverConfig?.environment.capabilities.offeredSourceControlProviders === true;
  const updateServerSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: "save offered source control hosts",
  });
  const canUpdateServerSettings = useAtomValue(
    serverEnvironment.updateSettings.permissionAtom(environmentId),
  );
  const scanButton = (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-xs"
            variant="ghost-muted"
            onClick={handleScan}
            disabled={discovery.isPending}
            aria-label={gt("Rescan server environment")}
          >
            <RefreshIcon refreshing={discovery.isPending} />
          </Button>
        }
      />
      <TooltipPopup side="top">{gt("Rescan Git and hosting integrations")}</TooltipPopup>
    </Tooltip>
  );

  return (
    <SettingsPageContainer>
      <ProjectDefaultsSettings category="source-control" />
      {environmentId === null ? (
        <SettingsSection
          id={searchableSetting("source-control").id}
          title={gt("Server environment")}
        >
          <p className="px-4 py-3 text-sm text-muted-foreground">
            {gt(
              "Connect an environment to inspect its version control tools and hosting integrations.",
            )}
          </p>
        </SettingsSection>
      ) : isInitialScanPending ? (
        <SourceControlSectionSkeleton
          title={gt("Version control") + environmentSuffix}
          headerAction={scanButton}
        />
      ) : hasDiscoveryItems ? (
        <SettingsSection
          id={searchableSetting("source-control").id}
          title={gt("Version control") + environmentSuffix}
          headerAction={scanButton}
        >
          {versionControlSystems.map((item) => (
            <SourceControlGitRow key={`vcs:${item.kind}`} item={item} />
          ))}
          {sourceControlProviders.map((item) => (
            <SourceControlProviderRow
              key={`provider:${item.kind}`}
              environmentId={environmentId}
              item={item}
              offered={{
                checked: isSourceControlProviderOffered(offerSettings, item.kind),
                disabled: !offeredSupported || !canUpdateServerSettings,
                onChange: (checked) =>
                  void updateServerSettings({
                    environmentId,
                    input: {
                      patch: { offeredSourceControlProviders: { [item.kind]: checked } },
                    },
                  }),
              }}
              onSaved={handleScan}
            />
          ))}
        </SettingsSection>
      ) : (
        <EmptySourceControlDiscovery
          error={discovery.error}
          isPending={discovery.isPending}
          onScan={handleScan}
        />
      )}

      <SourceControlWritingSettingsSection />
    </SettingsPageContainer>
  );
}
