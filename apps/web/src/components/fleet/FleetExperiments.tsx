import type { DesktopTmuxPane } from "@ntpo/contracts";
import { useAtomValue } from "@effect/atom-react";
import type { FleetSnapshot } from "@ntpo/client-runtime/state/fleet";
import { matchFleetHostEntries } from "@ntpo/client-runtime/state/fleet-heat";
import { useRef, useState } from "react";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";

import {
  lastCheckedLabel,
  STUDY_RETRY_LIMIT,
  useHomeStudies,
  type HomeStudy,
} from "~/research/home/useHomeStudies";
import { useOpenStudy } from "~/research/home/useOpenStudy";
import { useResearchLocale } from "~/research/i18n";
import { useProjects } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { fleetPageEnvironmentsAtom } from "~/state/fleet";
import { fleetHostReportsAtom } from "~/state/fleetHostMetrics";
import { cn } from "../../lib/utils";
import { ChevronDownIcon, RefreshCwIcon } from "../solar";
import { Button } from "../ui/button";
import { ToggleGroup, Toggle } from "../ui/toggle-group";
import { ChoiceSelect } from "../ui/choice-select";
import { Input } from "../ui/input";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { useRegisteredSshHosts } from "~/state/registeredSshHosts";

import { paneStatus, useDeviceTasks } from "./deviceTasks";
import { isConfigHost } from "./configuredGraph";
import { configuredAliases } from "./fleetDevices";
import { FleetAttentionTray, FleetDecisionList } from "./FleetAttentionTray";
import { FleetRunRow } from "./FleetRunRow";
import { FleetTmux } from "./FleetTmux";
import { FleetServerCard } from "./FleetServerCard";
import type { FleetConnection } from "./fleetConnection";
import {
  fleetAttentionItems,
  fleetServerGroup,
  fleetWorkingCount,
  WORK_FILTERS,
  type FleetWorkFilter,
} from "./fleetServerList";
import { buildFleetTopology, gpuOptionsForHostMetrics } from "./fleetTopologyModel";
import { groupFleetExperiments, hasSsh, pendingDecision } from "./groupFleetExperiments";

const GROUP_LABEL = "text-meta text-muted-foreground tabular-nums";
const GROUP_HEADING = "border-t border-border px-1 py-2.5";

type Props = {
  snapshot: FleetSnapshot;
  connections: ReadonlyMap<string, FleetConnection>;
  onManage: () => void;
  onAddSsh: ((alias?: string) => void) | undefined;
  initialAlias?: string | undefined;
};

export function FleetExperiments({
  snapshot,
  connections,
  onManage,
  onAddSsh,
  initialAlias,
}: Props) {
  const tasks = useDeviceTasks();
  const projects = useProjects();
  const environments = useAtomValue(fleetPageEnvironmentsAtom);
  const { reports } = useAtomValue(fleetHostReportsAtom);
  const primary = usePrimaryEnvironmentId();
  const {
    lastComplete,
    entries,
    loading,
    initialLoading,
    failures,
    failedEnvironmentIds,
    retry,
    refresh,
  } = useHomeStudies(projects);
  const [filter, setFilter] = useState<FleetWorkFilter>("all");
  const [idleChoice, setIdleChoice] = useState<boolean | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const configured = useRegisteredSshHosts(environments.flatMap((e) => e.sshAliases));
  const local = configuredAliases(configured.data);
  const hosts = groupFleetExperiments(snapshot, environments, primary, entries, false, local);
  const hostEntries = matchFleetHostEntries({
    machines: snapshot.machines,
    sshAliases: new Map(environments.map((env) => [env.environmentId, env.sshAliases])),
    reports,
    primaryEnvironmentId: primary,
  });
  const hostMetricsByMachineId = new Map(
    [...hostEntries].map(([id, entry]) => [id, entry.metrics]),
  );
  // The graph counts the same work, so a server reads alike in both places.
  const servers = new Map(
    buildFleetTopology({
      hosts,
      deviceSnapshots: new Map([...tasks.devices].filter(([alias]) => local.has(alias))),
      connections,
      hostMetricsByMachineId,
      currentMachineId: null,
    }).map((server) => [server.id, server]),
  );
  const ko = useResearchLocale() === "ko";
  const open = useOpenStudy(useNewThreadHandler());
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState(false);
  async function visit(study: HomeStudy, runId?: string) {
    setOpening(true);
    setError(false);
    try {
      if (!(await open(study, runId))) setError(true);
    } catch {
      setError(true);
    } finally {
      setOpening(false);
    }
  }
  const [query, setQuery] = useState(initialAlias ?? "");

  const needle = query.trim().toLowerCase();
  const matches = (value: string) => value.toLowerCase().includes(needle);
  // The alias a sidebar row opened, until the search changes.
  const opened = initialAlias && query === initialAlias ? initialAlias : null;
  // Decisions can precede placement, including a follow-up after an earlier run.
  const decisions = opened
    ? []
    : entries
        .flatMap((study) => {
          const question = pendingDecision(study);
          if (
            !question ||
            ![
              study.project.title,
              study.state.study?.hypothesis ?? "",
              question.question ?? "",
            ].some(matches)
          )
            return [];
          return [{ study, question }];
        })
        .sort(
          (a, b) =>
            a.study.project.title.localeCompare(b.study.project.title) ||
            a.question.id.localeCompare(b.question.id),
        );
  // What the search leaves of each server, before the filter. The tabs count it.
  const found = hosts.flatMap((host) => {
    if (opened && !host.localAliases.has(opened)) return [];
    const matchHost = [host.label, host.via ?? "", ...host.aliases].some(matches);
    const matchPane = (pane: DesktopTmuxPane) =>
      matchHost || matches(pane.name) || matches(pane.command) || matches(pane.preview ?? "");
    const server = servers.get(host.id);
    if (!server) return [];
    const routes = [...host.localAliases].filter((alias) => local.has(alias));
    const alias =
      initialAlias && routes.includes(initialAlias)
        ? initialAlias
        : server.sshAlias && local.has(server.sshAlias)
          ? server.sshAlias
          : routes[0];
    const panes = server.panes?.filter(matchPane) ?? [];
    const experiments = host.experiments.filter(
      (exp) =>
        matchHost ||
        [
          exp.study.project.title,
          exp.study.state.study?.hypothesis ?? "",
          exp.run.runId ?? "",
          exp.run.conditionLabel,
        ].some(matches),
    );
    const threads = host.threads.filter((thread) => matchHost || matches(thread.title));
    if (!matchHost && !panes.length && !experiments.length && !threads.length) return [];
    const savedState = connections.get(host.id)?.state ?? "unknown";
    return [
      {
        ...host,
        alias,
        panes,
        experiments,
        threads,
        paneAliases: server.paneAliases,
        phaseCounts: server.phaseCounts,
        savedState,
        // A search for the shell itself shows it; one for its server keeps idle shells folded.
        expandIdle: needle.length > 0 && !matchHost && panes.some((p) => paneStatus(p) === "idle"),
        // The search narrows the rows, not what the server is doing.
        group: fleetServerGroup({
          work: host,
          savedState,
          environmentFailed:
            host.environmentId !== null && failedEnvironmentIds.includes(host.environmentId),
          device: server.panes === null ? undefined : { kind: "list", panes: server.panes },
          readsPanes: alias !== undefined && window.desktopBridge?.readTmux !== undefined,
        }),
      },
    ];
  });
  // The graph's order depends on names alone, so a server never moves because its work changed.
  const position = new Map([...servers.keys()].map((id, index) => [id, index]));
  found.sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0));
  const attention = fleetAttentionItems(decisions, found);
  const keep = WORK_FILTERS[filter];
  const visible = found.flatMap((host) => {
    const experiments = filter === "all" ? host.experiments : host.experiments.filter(keep.run);
    const threads = filter === "all" ? host.threads : host.threads.filter(keep.thread);
    const panes = new Set(filter === "all" ? host.panes : host.panes.filter(keep.pane));
    if (filter !== "all" && !experiments.length && !threads.length && !panes.size) return [];
    // The card lists its own route. Only show additional panes on the route that supplied them.
    const paneFilter = (alias: string | undefined) => (pane: DesktopTmuxPane) =>
      panes.has(pane) && host.paneAliases.get(pane.key) === alias;
    const otherAliases = new Set(host.paneAliases.values());
    if (host.alias !== undefined) otherAliases.delete(host.alias);
    return [{ ...host, experiments, threads, paneFilter, otherAliases }];
  });
  const active = visible.filter((host) => host.group === "active");
  const unchecked = visible.filter((host) => host.group === "check");
  const idle = visible.filter((host) => host.group === "idle");
  const idleOpen = needle.length > 0 || (idleChoice ?? active.length === 0);
  const empty = !visible.length && (filter === "working" || !decisions.length);
  const refreshLabel = ko ? "새로고침" : "Refresh";
  const filterLabel = ko ? "작업 필터" : "Filter tasks";
  const options = [
    { value: "all", label: ko ? "전체" : "All", count: 0 },
    {
      value: "attention",
      label: ko ? "확인 필요" : "Needs attention",
      count: attention.length,
    },
    { value: "working", label: ko ? "작업 중" : "Working", count: fleetWorkingCount(found) },
  ] as const;
  const serverRow = (host: (typeof visible)[number]) => {
    const gpuOptions = gpuOptionsForHostMetrics(hostMetricsByMachineId.get(host.id));
    return (
      <FleetServerCard
        key={host.id}
        host={host}
        alias={host.alias}
        savedState={host.savedState}
        phaseCounts={host.phaseCounts}
        gpuOptions={gpuOptions}
        paneFilter={host.paneFilter(host.alias)}
        expandIdle={host.expandIdle}
        onSettings={() => {
          if (isConfigHost(host) && onAddSsh) onAddSsh(host.label);
          else onManage();
        }}
        ko={ko}
      >
        {host.experiments.map((experiment) => {
          const { project } = experiment.study;
          return (
            <FleetRunRow
              key={JSON.stringify([project.environmentId, project.id, experiment.run.runId])}
              experiment={experiment}
              ko={ko}
              showOutput={filter === "all"}
              opening={opening}
              onOpen={(study, runId) => void visit(study, runId)}
            />
          );
        })}
        {[...host.otherAliases].map((alias) => (
          <FleetTmux
            key={alias}
            ko={ko}
            secondary
            aliases={[alias]}
            gpuOptions={gpuOptions}
            paneFilter={host.paneFilter(alias)}
            expandIdle={host.expandIdle}
          />
        ))}
      </FleetServerCard>
    );
  };
  const idleLabel = `${ko ? "작업 없음" : "No work"} ${idle.length}`;
  return (
    <section
      className="@container flex min-w-0 flex-col gap-3"
      aria-label={ko ? "장비별 작업" : "Tasks by machine"}
    >
      <h2 className="sr-only">{ko ? "장비별 작업" : "Tasks by machine"}</h2>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-32 flex-1">
          <Input
            ref={search}
            type="search"
            size="compact"
            aria-label={ko ? "장비 및 작업 검색" : "Search machines and runs"}
            placeholder={ko ? "장비 또는 작업 검색" : "Device or task"}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="hidden @3xl:block">
          <ToggleGroup
            aria-label={filterLabel}
            value={[filter]}
            onValueChange={([value]) => {
              const next = options.find((option) => option.value === value);
              if (next) setFilter(next.value);
            }}
          >
            {options.map((option) => (
              <Toggle key={option.value} value={option.value}>
                {option.label}
                {option.count > 0 ? <span className="tabular-nums"> {option.count}</span> : null}
              </Toggle>
            ))}
          </ToggleGroup>
        </div>
        <div className="max-w-full @3xl:hidden">
          <ChoiceSelect
            inline
            aria-label={filterLabel}
            options={options.map(({ value, label, count }) => ({
              value,
              label: count > 0 ? `${label} ${count}` : label,
            }))}
            value={filter}
            onValueChange={setFilter}
          />
        </div>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost-muted"
                aria-label={refreshLabel}
                aria-busy={loading}
                disabled={loading}
                onClick={() => {
                  refresh();
                  if (opened && local.has(opened)) void tasks.refresh(opened);
                  if (window.desktopBridge?.discoverSshHosts) configured.refresh();
                }}
              />
            }
          >
            <RefreshCwIcon
              aria-hidden
              className={loading ? "size-3.5 motion-safe:animate-spin" : "size-3.5"}
            />
          </TooltipTrigger>
          <TooltipPopup>{refreshLabel}</TooltipPopup>
        </Tooltip>
      </div>
      {configured.error && (
        <p role="alert" className="text-xs text-warning">
          {ko
            ? "SSH 설정을 읽지 못했어요. 새로고침해 주세요."
            : "Cannot read SSH config. Refresh to try again."}
        </p>
      )}
      {failures > 0 ? (
        <p
          className={`text-xs ${retry ? "text-muted-foreground" : "text-warning"}`}
          role={retry ? "status" : "alert"}
        >
          {retry
            ? ko
              ? `프로젝트 ${failures}개의 작업 상태를 다시 읽고 있어요 (${retry.attempt}/${STUDY_RETRY_LIMIT})`
              : `Reading ${failures} projects again (${retry.attempt}/${STUDY_RETRY_LIMIT})`
            : ko
              ? `프로젝트 ${failures}개의 작업 상태를 읽지 못했어요. 일부 작업이 표시되지 않을 수 있어요.`
              : `Could not read ${failures} projects. Some tasks may be missing.`}
          {lastComplete && (
            <span className="block text-xs text-muted-foreground">
              {lastCheckedLabel(lastComplete, ko)}
            </span>
          )}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {ko
            ? "작업을 열지 못했어요. 프로젝트 연결을 확인해 주세요."
            : "Could not open this study. Check the project connection."}
        </p>
      ) : null}
      {filter === "all" ? (
        <FleetAttentionTray
          items={attention}
          connections={connections}
          ko={ko}
          opening={opening}
          onOpenStudy={(study, runId) => void visit(study, runId)}
          onShowAll={() => setFilter("attention")}
        />
      ) : null}
      <div className="flex flex-col">
        {filter === "attention" ? (
          <FleetDecisionList
            decisions={decisions}
            ko={ko}
            opening={opening}
            onOpenStudy={(study) => void visit(study)}
          />
        ) : null}
        {/* One list with keys, so a server keeps its open log when it moves between groups. */}
        {[
          ...active.map(serverRow),
          unchecked.length > 0 ? (
            <h3 key="unchecked" className={GROUP_HEADING}>
              <span className={GROUP_LABEL}>
                {ko ? "연결 확인 필요" : "Connection to check"} {unchecked.length}
              </span>
            </h3>
          ) : null,
          ...unchecked.map(serverRow),
        ]}
        {idle.length > 0 ? (
          <Collapsible open={idleOpen} onOpenChange={setIdleChoice}>
            {needle ? (
              <h3 className={GROUP_HEADING}>
                <span className={GROUP_LABEL}>{idleLabel}</span>
              </h3>
            ) : (
              <h3>
                <CollapsibleTrigger
                  className={cn(
                    GROUP_HEADING,
                    "flex w-full items-center gap-2 text-left outline-hidden hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  )}
                >
                  <ChevronDownIcon
                    aria-hidden
                    className={cn(
                      "size-4 shrink-0 text-muted-foreground motion-safe:transition-transform",
                      idleOpen && "rotate-180",
                    )}
                  />
                  <span className={GROUP_LABEL}>{idleLabel}</span>
                </CollapsibleTrigger>
              </h3>
            )}
            <CollapsiblePanel>{idle.map(serverRow)}</CollapsiblePanel>
          </Collapsible>
        ) : null}
        {empty ? (
          <div className="flex flex-wrap items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
            <span role="status">
              {initialLoading
                ? ko
                  ? "작업 확인 중…"
                  : "Checking tasks…"
                : ko
                  ? "표시할 장비나 작업이 없어요."
                  : "No matching machines or tasks."}
            </span>
            {!initialLoading && (filter !== "all" || query) ? (
              <Button
                size="compact"
                variant="outline"
                onClick={() => {
                  setFilter("all");
                  setQuery("");
                  search.current?.focus();
                }}
              >
                {ko ? "필터 초기화" : "Clear filters"}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      {!hosts.some(hasSsh) && !initialLoading && !configured.isPending ? (
        <p className="text-xs leading-relaxed text-muted-foreground">
          {ko
            ? "원격 기기를 추가하면 여기에서 장비별 작업과 대화를 확인할 수 있어요."
            : "Add a remote device to see its tasks and conversations here."}
        </p>
      ) : null}
    </section>
  );
}
