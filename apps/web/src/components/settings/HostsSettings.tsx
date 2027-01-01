import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type EnvironmentMachineKind,
} from "@ntpo/contracts";
import { limitsNotice } from "@ntpo/shared/usageLimits";
import { useContext } from "react";

import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { cn } from "~/lib/utils";
import { useResearchLocale } from "~/research/i18n";
import { HOST_STATUS_REFRESH_MS, hostStatusAtom, refreshHostStatus } from "~/state/hostStatus";
import { useEnvironmentScope } from "~/state/session";
import { Badge } from "../ui/badge";
import { useLimitText } from "../usage/limitText";
import { LimitWindows, ZeroSpendCap } from "../usage/UsageLimits";
import { EnvironmentRow } from "./EnvironmentRow";
import { FoldedSettingsSection } from "./FoldedSettingsSection";
import { type HostCardView, type HostMeterView, hostCards, notAvailable } from "./hostStatusView";
import { providerClients } from "./providerDriverMeta";
import { ProviderHostMatrixSection } from "./ProviderHostMatrixSection";
import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";

const TONE_BADGE = {
  ok: "success",
  stale: "warning",
  unavailable: "error",
} as const satisfies Record<HostCardView["tone"], "success" | "warning" | "error">;

function MeterBar({ meter }: { readonly meter: HostMeterView }) {
  const ko = useResearchLocale() === "ko";
  const used = meter.usedPercent;
  return (
    <>
      <span className="text-muted-foreground">{meter.label}</span>
      <div
        role="meter"
        aria-label={ko ? `${meter.label} 사용량` : `${meter.label} in use`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={used ?? undefined}
        aria-valuetext={meter.detail}
        className="h-1.5 overflow-hidden rounded-full bg-muted"
      >
        {used === null ? null : (
          <div
            className={cn(
              "h-full rounded-full",
              used >= 90 ? "bg-destructive" : used >= 75 ? "bg-warning" : "bg-foreground/50",
            )}
            style={{ width: `${used}%` }}
          />
        )}
      </div>
      <span className="truncate text-end text-muted-foreground tabular-nums">{meter.detail}</span>
    </>
  );
}

export function HostCard({
  card,
  kind,
  now,
}: {
  readonly card: HostCardView;
  readonly kind: EnvironmentMachineKind;
  readonly now: number;
}) {
  const { ko, text } = useLimitText();
  return (
    <EnvironmentRow
      kind={kind}
      label={card.label}
      subtitle={[
        card.platform ?? (ko ? "운영체제 알 수 없음" : "Platform not reported"),
        card.version,
      ]
        .filter((part) => part !== null)
        .join(" · ")}
      detail={
        <div className="flex flex-col gap-3 pt-3 text-xs empty:hidden">
          {card.message ? (
            <p className="break-words text-muted-foreground">{card.message}</p>
          ) : null}
          {card.omitted === null ? null : (
            <div className="flex flex-col gap-0.5 break-words text-muted-foreground">
              <p className="text-foreground">{card.omitted.summary}</p>
              {card.omitted.messages.map((message) => (
                <p key={message}>{message}</p>
              ))}
            </div>
          )}
          {card.meters === null ? null : (
            <div className="grid grid-cols-[5.5rem_minmax(3rem,1fr)_minmax(0,auto)] items-center gap-x-3 gap-y-1.5">
              {card.meters.map((meter) => (
                <MeterBar key={meter.label} meter={meter} />
              ))}
              <span className="text-muted-foreground">{ko ? "부하" : "Load"}</span>
              <span className="col-span-2 text-foreground tabular-nums">
                {card.loadAverage ?? notAvailable(ko)}
              </span>
              {card.threads ? (
                <>
                  <span className="text-muted-foreground">{ko ? "대화" : "Threads"}</span>
                  <span className="col-span-2 text-foreground tabular-nums">
                    {ko
                      ? `실행 중 ${card.threads.running} · 입력 대기 ${card.threads.waiting} · 대기열 ${card.threads.queued}`
                      : `${card.threads.running} running · ${card.threads.waiting} waiting for input · ${card.threads.queued} queued`}
                  </span>
                </>
              ) : null}
            </div>
          )}
          {card.quotas.map((quota) => {
            const notice = limitsNotice(quota.limits);
            return (
              <div key={quota.instanceId} className="flex min-w-0 flex-col gap-1">
                <span className="truncate text-muted-foreground">
                  {quota.displayName ??
                    providerClients.get(quota.driver)?.label ??
                    String(quota.driver)}
                </span>
                {notice ? (
                  <span className="text-muted-foreground">{text(notice)}</span>
                ) : (
                  <LimitWindows
                    compact
                    driver={quota.driver}
                    windows={quota.limits.windows}
                    now={now}
                  />
                )}
                {quota.limits.zeroSpendCap ? <ZeroSpendCap /> : null}
              </div>
            );
          })}
        </div>
      }
    >
      <Badge variant={TONE_BADGE[card.tone]}>{card.status}</Badge>
    </EnvironmentRow>
  );
}

/** Mounted only while the section is open, so a closed section reads nothing. */
function HostsPanel({
  environmentId,
  localLabel,
  localKind,
}: {
  readonly environmentId: EnvironmentId;
  readonly localLabel: string;
  readonly localKind: EnvironmentMachineKind;
}) {
  const ko = useResearchLocale() === "ko";
  const registry = useContext(RegistryContext);
  const atom = hostStatusAtom(environmentId);
  const result = useAtomValue(atom);
  const reachesHosts = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  useLiveRefresh(() => refreshHostStatus(registry, atom), {
    key: `host-status:${environmentId}`,
    intervalMs: HOST_STATUS_REFRESH_MS,
  });

  if (result._tag === "Initial") {
    return (
      <p className="px-3 py-2.5 text-xs text-muted-foreground sm:px-4">
        {ko ? "호스트를 읽는 중이에요…" : "Reading hosts…"}
      </p>
    );
  }
  if (result._tag === "Failure") {
    return (
      <p className="px-3 py-2.5 text-xs text-muted-foreground sm:px-4">
        {ko ? "호스트 상태를 읽지 못했어요." : "Could not read host status."}
      </p>
    );
  }
  const now = result.timestamp;
  return (
    <>
      {hostCards(result.value.hosts, now, localLabel, ko).map((card) => (
        <HostCard key={card.key} card={card} kind={card.local ? localKind : "server"} now={now} />
      ))}
      {reachesHosts ? null : (
        <p className="px-3 py-2.5 text-xs text-muted-foreground sm:px-4">
          {ko
            ? "대화를 실행할 권한이 있는 연결에서만 SSH 호스트를 볼 수 있어요."
            : "Connected SSH hosts are listed for sessions that can operate threads."}
        </p>
      )}
    </>
  );
}

export function HostsSettings({
  environmentId,
  localLabel,
  localKind,
}: {
  readonly environmentId: EnvironmentId;
  readonly localLabel: string;
  readonly localKind: EnvironmentMachineKind;
}) {
  const ko = useResearchLocale() === "ko";
  const setting = useTranslatedSearchableSetting();
  const { id, title } = setting("hosts");
  return (
    <>
      <FoldedSettingsSection
        id={id}
        title={title}
        summary={ko ? "이 기기와 연결된 SSH 호스트" : "This machine and connected SSH hosts"}
      >
        <HostsPanel environmentId={environmentId} localLabel={localLabel} localKind={localKind} />
      </FoldedSettingsSection>
      <ProviderHostMatrixSection environmentId={environmentId} />
    </>
  );
}
