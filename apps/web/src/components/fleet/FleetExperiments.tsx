import type { DesktopTmuxPane } from "@ntpo/contracts";
import { useAtomValue } from "@effect/atom-react";
import type { FleetSnapshot } from "@ntpo/client-runtime/state/fleet";
import { useRef, useState } from "react";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";

import { lastCheckedLabel, useHomeStudies, type HomeStudy } from "~/research/home/useHomeStudies";
import { useOpenStudy } from "~/research/home/useOpenStudy";
import { useResearchLocale, useResearchText } from "~/research/i18n";
import { useProjects } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { fleetPageEnvironmentsAtom } from "~/state/fleet";
import { ArrowRightIcon, EllipsisIcon, RefreshCwIcon } from "../solar";
import { Button } from "../ui/button";
import { ToggleGroup, Toggle } from "../ui/toggle-group";
import { ChoiceSelect } from "../ui/choice-select";
import { Input } from "../ui/input";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { useRegisteredSshHosts } from "~/state/registeredSshHosts";

import {
  paneIsWorking,
  paneNeedsAttention,
  paneStatus,
  readablePanes,
  useDeviceTasks,
} from "./deviceTasks";
import { isConfigHost } from "./configuredGraph";
import { configuredAliases } from "./fleetDevices";
import { FleetRunRow } from "./FleetRunRow";
import { FleetServerCard } from "./FleetServerCard";
import type { FleetConnection } from "./fleetConnection";
import { buildFleetTopology } from "./fleetTopologyModel";
import {
  groupFleetExperiments,
  hasSsh,
  isRunning,
  needsAttention,
  pendingDecision,
} from "./groupFleetExperiments";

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
  const primary = usePrimaryEnvironmentId();
  const { lastComplete, entries, loading, initialLoading, failures, refresh } =
    useHomeStudies(projects);
  const [filter, setFilter] = useState("all");
  const search = useRef<HTMLInputElement>(null);
  const configured = useRegisteredSshHosts(environments.flatMap((e) => e.sshAliases));
  const local = configuredAliases(configured.data);
  const hosts = groupFleetExperiments(snapshot, environments, primary, entries, false, local);
  // The graph counts the same work, so a server reads alike in both places.
  const servers = new Map(
    buildFleetTopology({
      hosts,
      deviceSnapshots: tasks.devices,
      connections,
      currentMachineId: null,
    }).map((server) => [server.id, server]),
  );
  const ko = useResearchLocale() === "ko";
  const { studyQuestionKind } = useResearchText();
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
  // Decisions can precede placement, including a follow-up after an earlier run.
  const decisions =
    (filter === "all" || filter === "attention") && !(initialAlias && query === initialAlias)
      ? entries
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
          )
      : [];
  const visible = hosts.flatMap((host) => {
    if (initialAlias && query === initialAlias && !host.localAliases.has(initialAlias)) return [];
    const matchHost = [host.label, host.via ?? "", ...host.aliases].some(matches);
    const paneFilter = (pane: DesktopTmuxPane) => {
      if (filter === "attention" && !paneNeedsAttention(pane)) return false;
      if (filter === "working" && !paneIsWorking(pane)) return false;
      return (
        matchHost || matches(pane.name) || matches(pane.command) || matches(pane.preview ?? "")
      );
    };
    const routes = [...host.localAliases].filter((alias) => local.has(alias));
    const listed = (alias: string) => readablePanes(tasks.devices.get(alias));
    // Every route reaches the same server, so one that was already read speaks for it.
    const alias =
      initialAlias && routes.includes(initialAlias)
        ? initialAlias
        : (routes.find((route) => listed(route) !== null) ?? routes[0]);
    const devicePanes = (alias === undefined ? null : listed(alias))?.filter(paneFilter) ?? [];
    const hasTerminals = devicePanes.length > 0;
    const experiments = host.experiments.filter((exp) => {
      if (filter === "attention" && !needsAttention(exp)) return false;
      if (filter === "working" && !isRunning(exp)) return false;
      return (
        matchHost ||
        [
          exp.study.project.title,
          exp.study.state.study?.hypothesis ?? "",
          exp.run.runId ?? "",
          exp.run.conditionLabel,
        ].some(matches)
      );
    });
    const threads = host.threads.filter((t) => {
      if (filter === "attention" && t.state !== "attention") return false;
      if (filter === "working" && t.state !== "running") return false;
      return matchHost || matches(t.title);
    });
    if (!hasTerminals && !threads.length && !experiments.length && (!matchHost || filter !== "all"))
      return [];
    const hostNeedsAttention =
      devicePanes.some(paneNeedsAttention) ||
      experiments.some(needsAttention) ||
      threads.some((t) => t.state === "attention");
    const hostWorking =
      devicePanes.some(paneIsWorking) ||
      experiments.some(isRunning) ||
      threads.some((t) => t.state === "running");
    return [
      {
        ...host,
        experiments,
        threads,
        paneFilter,
        alias,
        // A search for the shell itself shows it; one for its server keeps idle shells folded.
        expandIdle:
          needle.length > 0 && !matchHost && devicePanes.some((p) => paneStatus(p) === "idle"),
        hasTerminals,
        hostNeedsAttention,
        hostWorking,
      },
    ];
  });
  // Devices needing reply/approval come first, then working devices, then idle devices.
  const hostRank = (host: (typeof visible)[number]) =>
    host.hostNeedsAttention
      ? 0
      : host.hostWorking || host.hasTerminals || host.experiments.length || host.threads.length
        ? 1
        : 2;
  visible.sort((a, b) => hostRank(a) - hostRank(b));
  const experiments = visible.flatMap((h) => h.experiments);
  const waiting = experiments.filter(
    ({ run }) => run.status === "queued" || run.status === "cancel_requested",
  ).length;
  const attention = experiments.filter(needsAttention).length + decisions.length;
  const empty = !visible.length && !decisions.length;
  const more = ko ? "장비 더보기" : "More device options";
  const refreshLabel = ko ? "새로고침" : "Refresh";
  const filterLabel = ko ? "작업 필터" : "Filter tasks";
  const options = [
    { value: "all", label: ko ? "전체" : "All" },
    { value: "attention", label: ko ? "답변 대기" : "Waiting for reply" },
    { value: "working", label: ko ? "작업 중" : "Working" },
  ];
  return (
    <section
      className="@container flex min-w-0 flex-col gap-3"
      aria-label={ko ? "장비별 작업" : "Tasks by machine"}
    >
      <header className="flex min-h-10 items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
          <h2 className="text-base font-semibold">{ko ? "장비별 작업" : "Tasks by machine"}</h2>
          {(experiments.length > 0 || attention > 0) && (
            <p className="mt-0.5 flex flex-wrap gap-x-3 text-meta text-muted-foreground tabular-nums">
              <span>
                {ko ? "실험 중" : "Experiments running"} {experiments.filter(isRunning).length}
              </span>
              {!!waiting && (
                <span>
                  {ko ? "대기" : "Waiting"} {waiting}
                </span>
              )}
              <span>
                {ko ? "확인 필요" : "Needs attention"} {attention}
              </span>
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={refreshLabel}
            aria-busy={loading}
            disabled={loading}
            onClick={() => {
              refresh();
              if (initialAlias && local.has(initialAlias) && query === initialAlias)
                void tasks.refresh(initialAlias);
              if (window.desktopBridge?.discoverSshHosts) configured.refresh();
            }}
          >
            <RefreshCwIcon
              aria-hidden
              className={loading ? "size-3.5 motion-safe:animate-spin" : "size-3.5"}
            />
          </Button>
          <Menu>
            <MenuTrigger render={<Button size="icon-sm" variant="ghost-muted" aria-label={more} />}>
              <EllipsisIcon aria-hidden />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem onClick={onManage}>{ko ? "연결 관리" : "Connections"}</MenuItem>
              {onAddSsh && (
                <MenuItem onClick={() => onAddSsh()}>{ko ? "기기 추가" : "Add device"}</MenuItem>
              )}
            </MenuPopup>
          </Menu>
        </div>
      </header>
      {configured.error && (
        <p role="alert" className="text-xs text-warning">
          {ko
            ? "SSH 설정을 읽지 못했어요. 새로고침해 주세요."
            : "Cannot read SSH config. Refresh to try again."}
        </p>
      )}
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
        <div className="hidden @min-[54rem]:block">
          <ToggleGroup
            aria-label={filterLabel}
            value={[filter]}
            onValueChange={([value]) => {
              if (value) setFilter(value);
            }}
          >
            {options.map((option) => (
              <Toggle key={option.value} value={option.value}>
                {option.label}
              </Toggle>
            ))}
          </ToggleGroup>
        </div>
        <div className="max-w-full @min-[54rem]:hidden">
          <ChoiceSelect
            inline
            aria-label={filterLabel}
            options={options}
            value={filter}
            onValueChange={setFilter}
          />
        </div>
      </div>
      {failures > 0 ? (
        <p className="text-xs text-warning" role="alert">
          {ko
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
      <div className="flex flex-col gap-3">
        {visible.map((host) => (
          <FleetServerCard
            key={host.id}
            host={host}
            alias={host.alias}
            savedState={connections.get(host.id)?.state ?? "unknown"}
            phaseCounts={servers.get(host.id)?.phaseCounts}
            paneFilter={host.paneFilter}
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
          </FleetServerCard>
        ))}
        {!!decisions.length && (
          <section
            aria-label={ko ? "결정 대기" : "Pending decisions"}
            className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border bg-card"
          >
            <h3 className="px-4 py-3 text-sm font-semibold">
              {ko ? "결정 대기" : "Pending decisions"}
            </h3>
            {decisions.map(({ study, question }) => (
              <div
                key={JSON.stringify([
                  study.project.environmentId,
                  study.project.id,
                  study.state.study?.studyId,
                ])}
                className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5"
              >
                <div className="min-w-40 flex-1 wrap-anywhere">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1.5 font-medium text-foreground">
                      <span className="size-1.5 rounded-full bg-warning" aria-hidden />
                      {question.kind === "plan_approval"
                        ? ko
                          ? "승인 대기"
                          : "Awaiting approval"
                        : studyQuestionKind[question.kind]}
                    </span>
                    {study.project.title}
                  </div>
                  <p className="mt-1 text-sm break-keep">
                    {question.question || study.state.study?.hypothesis}
                  </p>
                </div>
                <Button
                  size="compact"
                  variant="ghost-muted"
                  aria-label={(ko ? "작업 열기 " : "Open study ") + study.project.title}
                  disabled={opening}
                  onClick={() => void visit(study)}
                >
                  {ko ? "작업 열기" : "Open study"}
                  <ArrowRightIcon className="size-3.5" />
                </Button>
              </div>
            ))}
          </section>
        )}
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
