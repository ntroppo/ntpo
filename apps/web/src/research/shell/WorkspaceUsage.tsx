import { Link } from "@tanstack/react-router";
import type {
  EnvironmentId,
  HostStatusQuota,
  HostStatusMetrics,
  ServerProviderUsageWindow,
  ServerProvider,
} from "@ntpo/contracts";
import { useAtomValue } from "@effect/atom-react";
import { CHATGPT_USAGE_URL } from "@ntpo/shared/usageLimits";
import { ensureLocalApi } from "~/localApi";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { tr } from "../workbench/translations";
import { useState, type ReactNode } from "react";
import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { providerClients } from "~/components/settings/providerDriverMeta";
import {
  ArrowUpRightIcon,
  MonitorIcon,
  ChevronRightIcon,
  RefreshCwIcon,
  SlidersHorizontalIcon,
} from "~/components/solar";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { Button } from "~/components/ui/button";
import { Popover, PopoverTrigger, PopoverPopup, PopoverTitle } from "~/components/ui/popover";
import { hostStatusAtom } from "~/state/hostStatus";
import { useEnvironmentQuery } from "~/state/query";
import { useFleetSummary } from "~/state/fleet";
import { useResearchLocale } from "../i18n";

type UsageAccount = Pick<HostStatusQuota, "instanceId" | "driver" | "displayName"> & {
  limits?: HostStatusQuota["limits"];
};

export function usageAccounts(
  metrics: Pick<HostStatusMetrics, "quotas" | "providers">,
  providers: readonly ServerProvider[] | null,
) {
  // CLI detection alone doesn't establish a connection. A provider that can't
  // report sign-in status must supply an actual reading instead.
  const byId = new Map(providers?.map((p) => [p.instanceId, p]));
  const accounts = new Map<HostStatusQuota["instanceId"], UsageAccount>();
  for (const q of metrics.quotas) {
    const p = byId.get(q.instanceId);
    if (
      providers &&
      (!p ||
        !p.enabled ||
        !p.installed ||
        p.status === "disabled" ||
        p.auth.status === "unauthenticated" ||
        p.driver !== q.driver)
    )
      continue;
    if (
      p?.auth.status === "authenticated" ||
      q.limits.windows.length ||
      q.limits.zeroSpendCap ||
      q.limits.quotaPool
    )
      accounts.set(q.instanceId, q);
  }
  // Keep an authenticated account reachable for a manual retry even if its
  // first probe didn't return a quota record.
  for (const p of providers ?? []) {
    if (
      !accounts.has(p.instanceId) &&
      p.enabled &&
      p.installed &&
      p.status !== "disabled" &&
      p.auth.status === "authenticated"
    )
      accounts.set(p.instanceId, {
        instanceId: p.instanceId,
        driver: p.driver,
        displayName: p.displayName,
      });
  }
  for (const p of metrics.providers ?? []) {
    if (!p.enabled || p.cli === "missing") accounts.delete(p.instanceId);
  }
  return [...accounts.values()];
}

function usageLink(account: UsageAccount) {
  const url = account.limits?.externalUsage?.url;
  if (!url) return;
  if (account.driver === "codex" && url === CHATGPT_USAGE_URL)
    return { url, text: tr("ChatGPT에서 확인") };
  const parsed = URL.parse(url);
  if (
    account.driver === "opencode" &&
    parsed?.origin === "https://opencode.ai" &&
    !parsed.username &&
    !parsed.password &&
    parsed.pathname.startsWith("/console/")
  )
    return { url, text: tr("OpenCode에서 확인") };
}

function overview(windows: readonly ServerProviderUsageWindow[]) {
  const session = windows.find((w) => w.kind === "session");
  const weekly = windows.find((w) => w.kind === "weekly");
  if (session && weekly) return [session, weekly];
  if (session) return [session];
  if (weekly) return [weekly];
  return windows.slice(0, 1);
}

function resetLabel(time: string, ko: boolean) {
  const remaining = Math.ceil((Date.parse(time) - Date.now()) / 60000);
  if (remaining <= 0) return ko ? "초기화 확인 중" : "Reset pending";
  const days = Math.floor(remaining / 1440);
  const hours = Math.floor(remaining / 60) % 24;
  const mins = remaining % 60;
  const parts = [
    days ? days + (ko ? "일" : "d") : "",
    hours ? hours + (ko ? "시간" : "h") : "",
    !days && mins ? mins + (ko ? "분" : "m") : "",
  ]
    .filter(Boolean)
    .join(" ");
  return ko ? parts + " 후 초기화" : "Resets in " + parts;
}
export function periodLabel(w: ServerProviderUsageWindow, ko: boolean) {
  if (!ko) return w.label;
  return w.label.replace(
    /^(Go · )?(Weekly|Session|Monthly)(?= · |$)/u,
    (_, prefix, period) =>
      (prefix ?? "") + (period === "Session" ? "5h" : period === "Weekly" ? "주간" : "월간"),
  );
}

function QuotaRow({ account, ko }: { account: UsageAccount; ko: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const [linkError, setLinkError] = useState(false);
  const { driver, limits } = account;
  const label = account.displayName ?? providerClients.get(driver)?.label ?? driver;
  const windows = limits?.unavailable ? [] : (limits?.windows ?? []);
  const first = overview(windows);
  const visible = expanded ? [...first, ...windows.filter((w) => !first.includes(w))] : first;
  const external = usageLink(account);
  const state =
    limits?.unavailable?.reason === "probeFailed"
      ? tr("확인 실패")
      : limits?.zeroSpendCap
        ? tr("지출 한도 0")
        : tr("한도 정보 없음");
  const icon = (
    <ProviderInstanceIcon driverKind={driver} displayName={label} iconClassName="size-5" />
  );
  if (!windows.length && external) {
    return (
      <div className="px-2 py-2.5">
        <div className="flex items-center gap-3">
          {icon}
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{label}</span>
          <Button
            size="sm"
            variant="ghost"
            onClick={async () => {
              setLinkError(false);
              try {
                await ensureLocalApi().shell.openExternal(external.url);
              } catch {
                setLinkError(true);
              }
            }}
          >
            {external.text}
            <ArrowUpRightIcon className="size-3.5" aria-hidden />
          </Button>
        </div>
        {linkError ? (
          <p role="alert" className="ml-8 text-meta text-destructive">
            {tr("사용량 페이지를 열지 못했어요.")}
          </p>
        ) : null}
      </div>
    );
  }
  const row = (
    <>
      {icon}
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
          <span className="truncate text-sm font-medium">{label}</span>
          <span className="text-meta text-muted-foreground">
            {!windows.length
              ? state
              : first[0]?.resetsAt
                ? resetLabel(first[0].resetsAt, ko)
                : null}
          </span>
        </span>
        {visible.map((w, index) => (
          <span key={w.id} className="mt-1.5 block text-meta tabular-nums">
            <span className="flex items-center gap-2">
              <span className="min-w-8 max-w-[50%] text-muted-foreground">
                {periodLabel(w, ko)}
              </span>
              <span className="h-1.5 min-w-8 flex-1 overflow-hidden rounded-full bg-foreground/10">
                <span
                  className={
                    "block h-full rounded-full " +
                    (w.usedPercent >= 80 ? "bg-warning-foreground" : "bg-foreground/70")
                  }
                  style={{ width: w.usedPercent + "%" }}
                />
              </span>
              <span
                className={
                  "min-w-9 text-right " + (w.usedPercent >= 80 ? "text-warning-foreground" : "")
                }
              >
                {Math.round(w.usedPercent)}%
              </span>
            </span>
            {index > 0 && w.resetsAt ? (
              <span className="block text-right text-muted-foreground">
                {resetLabel(w.resetsAt, ko)}
              </span>
            ) : null}
          </span>
        ))}
        {expanded && limits ? (
          <span className="mt-2 block text-meta text-muted-foreground">
            {tr("마지막 확인")} {new Date(limits.checkedAt).toLocaleString(ko ? "ko-KR" : "en")}
          </span>
        ) : null}
      </span>
    </>
  );
  const classes = "flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left";
  return windows.length ? (
    <button
      type="button"
      className={
        classes +
        " hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:bg-accent motion-safe:transition-colors"
      }
      aria-expanded={expanded}
      onClick={() => setExpanded((v) => !v)}
    >
      {row}
      <ChevronRightIcon
        aria-hidden
        className={
          "size-4 text-muted-foreground transition-transform ease-legato motion-reduce:transition-none " +
          (expanded ? "duration-enter rotate-90" : "duration-exit")
        }
      />
    </button>
  ) : (
    <div className={classes}>{row}</div>
  );
}

function UsagePanel({ id, close }: { id: EnvironmentId; close: () => void }) {
  const ko = useResearchLocale() === "ko";
  const { machines } = useFleetSummary();
  const [picked, pick] = useState(id);
  const selected = machines.find((m) => m.environmentId === picked)?.environmentId ?? id;
  const { data, isPending, error, refresh } = useEnvironmentQuery(
    hostStatusAtom(selected, { local: true }),
  );
  const host = data?.hosts.find((h) => h.host === null);
  const metrics = host?.reachability === "ok" && !host.lastKnown ? host.metrics : null;
  const providers = useAtomValue(serverEnvironment.providersValueAtom(selected));
  const accounts = metrics ? usageAccounts(metrics, providers) : [];
  const canRefresh = useAtomValue(serverEnvironment.refreshProviders.permissionAtom(selected));
  const check = useAtomCommand(serverEnvironment.refreshProviders, { reportFailure: false });
  const [checking, setChecking] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = isPending || checking;
  const refreshUsage = async () => {
    if (busy) return;
    setChecking(true);
    setFailed(false);
    try {
      if (canRefresh) {
        const results = await Promise.allSettled(
          accounts.map(({ instanceId }) =>
            check({ environmentId: selected, input: { instanceId } }),
          ),
        );
        setFailed(results.some((r) => r.status === "rejected" || r.value._tag !== "Success"));
      }
      refresh();
    } finally {
      setChecking(false);
    }
  };
  const link =
    "flex min-h-10 items-center justify-between rounded-md px-2 py-2 text-sm hover:bg-accent";
  return (
    <>
      <div className="flex items-center gap-2 border-b border-border px-4 py-2">
        <PopoverTitle className="shrink-0">{ko ? "사용량" : "Usage"}</PopoverTitle>
        <div className="min-w-0 flex-1">
          {machines.length < 2 ? (
            <span className="flex items-center gap-2 text-detail text-muted-foreground">
              <MonitorIcon aria-hidden className="size-3.5 shrink-0" />
              <span className="truncate">{machines[0]?.label}</span>
            </span>
          ) : (
            <ChoiceSelect<EnvironmentId>
              inline
              aria-label={ko ? "기기 선택" : "Choose device"}
              icon={<MonitorIcon aria-hidden className="size-3.5" />}
              value={selected}
              options={machines.map(({ environmentId, label }) => ({
                value: environmentId,
                label,
              }))}
              disabled={checking}
              onValueChange={(next) => {
                setFailed(false);
                pick(next);
              }}
            />
          )}
        </div>
        <Button
          size="icon-sm"
          variant="ghost-muted"
          disabled={busy}
          aria-label={ko ? "사용량 새로고침" : "Refresh usage"}
          onClick={refreshUsage}
        >
          <RefreshCwIcon className={busy ? "size-4 motion-safe:animate-spin" : "size-4"} />
        </Button>
        <Link
          to="/settings/beta"
          onClick={close}
          aria-label={ko ? "사용량 설정" : "Usage settings"}
          className="rounded-md p-2 hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-safe:transition-colors"
        >
          <SlidersHorizontalIcon className="size-4" />
        </Link>
      </div>
      <div
        key={selected}
        className="max-h-[min(60dvh,calc(100dvh-12rem))] overflow-y-auto p-2"
        aria-live="polite"
      >
        {failed ? (
          <p role="alert" className="p-2 text-detail text-destructive">
            {tr("일부 계정의 사용량을 새로고침하지 못했어요.")}
          </p>
        ) : null}
        {error || (!metrics && !isPending) ? (
          <p className="p-2 text-detail text-muted-foreground">
            {ko
              ? "사용량을 확인하지 못했어요. 새로고침해 주세요."
              : "Could not load usage. Refresh to retry."}
          </p>
        ) : accounts.length ? (
          accounts.map((account) => <QuotaRow key={account.instanceId} ko={ko} account={account} />)
        ) : (
          <p className="p-2 text-detail text-muted-foreground">
            {isPending
              ? ko
                ? "확인 중…"
                : "Checking…"
              : ko
                ? "보고된 사용량이 없어요."
                : "No usage reported yet."}
          </p>
        )}
      </div>
      <div className="border-t border-border p-2">
        <Link className={link} to="/usage" onClick={close}>
          {ko ? "사용량 세부 정보 및 기록" : "Usage details and history"}
          <ChevronRightIcon className="size-4" />
        </Link>
        <Link
          className={link}
          to="/settings/providers"
          search={{ environmentId: selected }}
          onClick={close}
        >
          {ko ? "계정 관리" : "Manage accounts"}
          <ChevronRightIcon className="size-4" />
        </Link>
      </div>
    </>
  );
}

export function WorkspaceUsage({ id, children }: { id: EnvironmentId; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button size="xs" variant="ghost-muted" />}>
        <span className="flex items-center gap-3 text-2xs">{children}</span>
      </PopoverTrigger>
      <PopoverPopup
        width="lg"
        side="top"
        align="end"
        sideOffset={6}
        padding="none"
        className="max-w-[calc(100vw-1rem)]"
      >
        {open ? <UsagePanel key={id} id={id} close={() => setOpen(false)} /> : null}
      </PopoverPopup>
    </Popover>
  );
}
