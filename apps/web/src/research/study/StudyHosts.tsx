import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ResearchStudyTargetPreflightResult } from "@ntpo/contracts";
import { useState } from "react";
import { fleetPageEnvironmentsAtom } from "~/state/fleet";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { CheckIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { useResearch } from "../context";

export const hostsFrom = (text: string) => [
  ...new Set(
    text
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  ),
];

function formatRamGb(ramBytes: number | null): string | null {
  if (ramBytes === null || ramBytes <= 0) return null;
  const gb = ramBytes / 1024 ** 3;
  return gb >= 10 ? `${Math.round(gb)} GB` : `${gb.toFixed(1)} GB`;
}

export function StudyHosts({
  ko,
  source,
  value,
  change,
  customConfig,
  sshConfigFile,
  remoteCoordinator,
  onTelemetry,
}: {
  ko: boolean;
  customConfig: boolean;
  sshConfigFile?: string;
  remoteCoordinator: boolean;
  source: EnvironmentId | undefined;
  value: string;
  change: (s: string) => void;
  onTelemetry?: (host: string, result: ResearchStudyTargetPreflightResult) => void;
}) {
  const { calls } = useResearch();
  const primary = usePrimaryEnvironmentId();
  const machines = useAtomValue(fleetPageEnvironmentsAtom);
  const [checks, setChecks] = useState<
    Record<
      string,
      { pending: boolean; result?: ResearchStudyTargetPreflightResult; error?: string }
    >
  >({});
  const hosts = hostsFrom(value);
  const aliases = new Map<string, boolean | undefined>();
  const status = (connected: boolean | undefined) =>
    connected === undefined
      ? ko
        ? "미확인"
        : "Unverified"
      : connected
        ? ko
          ? "연결됨"
          : "Connected"
        : ko
          ? "연결 끊김"
          : "Offline";
  if (!customConfig && primary && primary === source)
    for (const machine of machines)
      for (const alias of machine.sshAliases)
        aliases.set(
          alias,
          aliases.has(alias) && aliases.get(alias) !== machine.connected
            ? undefined
            : machine.connected,
        );

  const checkHost = async (host: string) => {
    setChecks((prev) => ({ ...prev, [host]: { pending: true } }));
    const response = await calls.studyTargetPreflight({
      mode: "ssh",
      sshHost: host,
      ...(sshConfigFile?.trim() ? { sshConfigFile: sshConfigFile.trim() } : {}),
    });
    if (!response.ok) {
      const error =
        "message" in response.failure
          ? response.failure.message
          : ko
            ? "요청이 중단됐어요."
            : "Request interrupted.";
      setChecks((prev) => ({
        ...prev,
        [host]: { pending: false, error },
      }));
      return;
    }
    setChecks((prev) => ({ ...prev, [host]: { pending: false, result: response.value } }));
    if (response.value.ok) onTelemetry?.(host, response.value);
  };

  return (
    <div className="space-y-2 text-sm sm:col-span-2">
      <p className="text-muted-foreground">
        {ko
          ? "실험을 시작할 컴퓨터에서 사용하는 SSH 별칭을 쉼표로 구분해 주세요. 승인한 계획에 표시되는 장비 한 대에서 실행해요."
          : "Enter SSH aliases on the originating machine, separated by commas. Each approval runs on one named machine."}
      </p>
      {hosts.length > 0 && (
        <div className="space-y-1.5 rounded bg-muted/50 p-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p>
              {ko
                ? "SSH 사전 점검으로 연결·CPU·메모리·Node.js·git을 바로 확인할 수 있어요."
                : "Run SSH preflight to verify connectivity, CPU, RAM, Node.js, and git."}
            </p>
            <Button
              type="button"
              size="compact"
              variant="outline"
              onClick={() => void Promise.all(hosts.map((host) => checkHost(host)))}
            >
              {ko ? "전체 SSH 점검" : "Check all SSH"}
            </Button>
          </div>
          {hosts.map((h) => {
            const probe = checks[h];
            const res = probe?.result;
            const ram = res ? formatRamGb(res.ramBytes) : null;
            const needsNode = Boolean(remoteCoordinator && res?.ok && !res.nodeVersion);
            return (
              <div key={h} className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <p>
                    <span className="font-medium">{h}</span> · {status(aliases.get(h))}
                    {probe?.pending
                      ? ko
                        ? " · 점검 중..."
                        : " · checking..."
                      : res?.ok
                        ? ` · OK (${res.latencyMs}ms${res.cpuCores ? `, ${res.cpuCores}c` : ""}${ram ? `, ${ram}` : ""}${res.nodeVersion ? `, Node ${res.nodeVersion}` : ""}${res.gitAvailable ? ", git" : ""})`
                        : res && !res.ok
                          ? ` · ${ko ? "실패" : "Failed"}: ${res.error ?? "unreachable"}`
                          : probe?.error
                            ? ` · ${ko ? "오류" : "Error"}: ${probe.error}`
                            : ""}
                  </p>
                  {needsNode ? (
                    <p className="text-destructive">
                      {ko
                        ? "SSH 조정기를 쓰려면 원격 장비에 Node.js가 필요해요."
                        : "Node.js is required on this host for the SSH coordinator."}
                    </p>
                  ) : null}
                </div>
                <Button
                  type="button"
                  size="compact"
                  variant="ghost"
                  disabled={probe?.pending}
                  onClick={() => void checkHost(h)}
                >
                  {ko ? "점검" : "Check"}
                </Button>
              </div>
            );
          })}
          <p className="text-muted-foreground">
            {ko
              ? "실행 경로는 원격 임시 폴더예요. 프로젝트 파일은 자동으로 복사하지 않아요."
              : "Runs use a remote temporary folder. Project files are not copied automatically."}
          </p>
          {remoteCoordinator && (
            <p className="text-muted-foreground">
              {ko
                ? "SSH 조정기는 원격 장비에 Node.js가 필요해요."
                : "The SSH coordinator requires Node.js on the target."}
            </p>
          )}
        </div>
      )}
      {aliases.size > 0 && (
        <div className="flex flex-wrap gap-1">
          {[...aliases].map(([alias, connected]) => (
            <Button
              type="button"
              size="compact"
              key={alias}
              aria-pressed={hosts.includes(alias)}
              variant={hosts.includes(alias) ? "secondary" : "outline"}
              onClick={() =>
                change(
                  (hosts.includes(alias)
                    ? hosts.filter((h) => h !== alias)
                    : [...hosts, alias]
                  ).join(", "),
                )
              }
            >
              <span aria-hidden="true" className="inline-flex size-3.5 items-center justify-center">
                {hosts.includes(alias) && (
                  <CheckIcon className="size-3.5 text-info motion-safe:animate-micro-pop" />
                )}
              </span>
              {alias} · {status(connected)}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
