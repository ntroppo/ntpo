import type { DesktopTmuxPane } from "@ntpo/contracts";
import { useState } from "react";

import type { LoopBridge } from "../../../../../packages/research-workbench-core/src/execution.ts";
import { Button } from "../ui/button";
import { ChoiceSelect } from "../ui/choice-select";

type Choices = Awaited<ReturnType<NonNullable<LoopBridge["pins"]>>>;

/** Links a pane on `alias` to a running project, which then follows it. */
export function useObservationPin(alias: string | undefined, ko: boolean) {
  const bridge = (window as Window & { ntpoLoops?: LoopBridge }).ntpoLoops;
  const [choices, update] = useState<Choices | null>(null);
  const [selected, select] = useState("");
  const [status, notify] = useState("");
  const [shown, show] = useState(false);
  const refresh = async () => {
    const data = (await bridge?.pins?.()) ?? [];
    update(data);
    select(data.find((d) => d.observation?.alias === alias)?.token ?? data[0]?.token ?? "");
  };
  return {
    available: alias !== undefined && !!bridge?.pins && !!bridge.pin,
    shown,
    choices,
    selected,
    status,
    observation: choices?.find((d) => d.token === selected)?.observation,
    select: (token: string) => {
      select(token);
      notify("");
    },
    clearStatus: () => notify(""),
    open: () => {
      show(true);
      notify("");
      void refresh().catch(() =>
        notify(
          ko
            ? "프로젝트 목록을 읽지 못했어요. 다시 시도해 주세요."
            : "Could not load projects. Try again.",
        ),
      );
    },
    close: () => {
      show(false);
      update(null);
      notify("");
    },
    save: async (key: string | null) => {
      if (alias === undefined) return;
      try {
        if (!(await bridge?.pin?.(selected, alias, key))) throw Error();
        await refresh();
        notify(ko ? "저장됨" : "Saved");
      } catch {
        notify(ko ? "세션과 프로젝트를 다시 확인해 주세요." : "Refresh the session and project.");
      }
    },
  };
}

export function ObservationPin({
  pin,
  alias,
  panes,
  ko,
}: {
  readonly pin: ReturnType<typeof useObservationPin>;
  readonly alias: string;
  /** The panes that can be linked. */
  readonly panes: readonly DesktopTmuxPane[];
  readonly ko: boolean;
}) {
  const [paneKey, selectPane] = useState("");
  const { choices, observation } = pin;
  const linked = observation?.alias === alias;
  const pane =
    panes.find((p) => p.key === paneKey) ??
    panes.find((p) => linked && p.key === observation.key) ??
    panes[0];
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {choices === null ? null : choices.length === 0 ? (
        <span>
          {ko ? "홈에서 실행 프로젝트를 먼저 열어 주세요." : "Open a project on Home first."}
        </span>
      ) : (
        <>
          <ChoiceSelect
            inline
            aria-label={ko ? "실행 프로젝트" : "Project"}
            options={choices.map((d) => ({
              value: d.token,
              label:
                d.title +
                (d.observation ? " · " + d.observation.alias + "/" + d.observation.name : ""),
            }))}
            value={pin.selected}
            onValueChange={(token) => {
              pin.select(token);
              selectPane("");
            }}
          />
          {pane && panes.length > 1 && (
            <ChoiceSelect
              inline
              aria-label={ko ? "연결할 창" : "Pane to link"}
              options={panes.map((p) => ({
                value: p.key,
                label: p.jobState ? p.name : p.name + " · " + p.window + "." + p.index,
              }))}
              value={pane.key}
              onValueChange={(key) => {
                selectPane(key);
                pin.clearStatus();
              }}
            />
          )}
          {pane ? (
            <Button size="compact" variant="outline" onClick={() => void pin.save(pane.key)}>
              {ko ? (observation ? "연결 변경" : "관측 연결") : "Pin pane"}
            </Button>
          ) : (
            <span>{ko ? "연결할 작업이 없어요." : "No live tasks."}</span>
          )}
          {linked && (
            <Button size="compact" variant="ghost-muted" onClick={() => void pin.save(null)}>
              {ko ? "프로젝트 연결 해제" : "Unpin"}
            </Button>
          )}
        </>
      )}
      <span role="status">{pin.status}</span>
      <Button size="compact" variant="ghost-muted" onClick={pin.close}>
        {ko ? "닫기" : "Close"}
      </Button>
    </div>
  );
}
