import {
  formatStorageBytes,
  type HostStorageMeter,
  type HostStoragePresentation,
} from "@ntpo/client-runtime/state/fleet-host-health";
import type { HostStorageHealth, ServerEventLoopStall } from "@ntpo/contracts";

import { preparationKo } from "../connectionProgressKo";

export function durationKo(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}초`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}분 ${seconds % 60}초`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}시간 ${minutes % 60}분`;
  return `${Math.floor(hours / 24)}일 ${hours % 24}시간`;
}

const CONNECTION_KO: Readonly<Record<string, string>> = {
  "Status unknown": "상태를 알 수 없음",
  Connecting: "연결 중",
  Reconnecting: "다시 연결 중",
  Unreachable: "연결할 수 없음",
  Degraded: "연결이 불안정함",
  "Needs attention": "확인 필요",
  "Client not supported": "지원하지 않는 클라이언트",
  Offline: "오프라인",
  "Not connected": "연결 안 됨",
  Stopped: "정지됨",
  Cancelled: "취소됨",
  "Removed from Boat": "Boat에서 제거됨",
  Starting: "시작 중",
  Stopping: "정지 중",
  Deleting: "삭제 중",
  Failed: "실패",
  "Resume it in Settings → Connections → Cloud machines.":
    "설정 → 연결 → 클라우드 머신에서 다시 켤 수 있어요",
  "Opening connection": "연결 여는 중",
  Syncing: "동기화 중",
  "Connecting to SSH host": preparationKo.connecting,
  "Checking ntpo runtime": preparationKo.checking,
  "Installing ntpo runtime. First setup can take a few minutes": preparationKo.uploading,
  "Starting ntpo": preparationKo.starting,
};

/** A connection's label or step in Korean; an error from the machine stays as it was sent. */
export const connectionTextKo = (text: string) => CONNECTION_KO[text] ?? text;

/** The share of a budget a store uses, for the alert and the lines under it. */
const usedKo = ({ bytes, budgetBytes }: HostStorageMeter) =>
  (bytes === null ? "알 수 없음" : formatStorageBytes(bytes)) +
  (budgetBytes === null ? "" : ` / ${formatStorageBytes(budgetBytes)}`);

export function storageAlertKo(storage: HostStoragePresentation): string | null {
  if (storage.alert === null) return null;
  const history = storage.action === "compact";
  const part = history ? storage.history : storage.memory;
  const times = Math.round((part.ratio ?? 0) * 10) / 10;
  return (
    `${history ? "대화 기록이" : "메모리 저장소가"} ${formatStorageBytes(part.bytes ?? 0)}로 ` +
    `한도 ${formatStorageBytes(part.budgetBytes ?? 0)}${times >= 2 ? `의 ${times}배예요` : "를 넘었어요"}` +
    (storage.level === "critical" ? ". 이 기기의 ntpo가 느려져요" : "")
  );
}

export function storageLinesKo(
  storage: HostStoragePresentation,
  health: HostStorageHealth,
): ReadonlyArray<string> {
  return [
    `대화 기록 ${usedKo(storage.history)} · 메모리 ${usedKo(storage.memory)}`,
    storage.archive === null
      ? null
      : `보관한 대화 ${health.archivedThreads}개, ${formatStorageBytes(health.archiveBytes ?? 0)}. 열면 복원돼요`,
    compactionResultKo(health),
  ].filter((line) => line !== null);
}

export function compactionResultKo({ lastCompaction: last }: HostStorageHealth): string | null {
  if (last === undefined) return null;
  return (
    (last.removedEvents === 0
      ? "정리할 만큼 오래된 기록이 없어요"
      : `오래된 기록 ${last.removedEvents.toLocaleString("ko-KR")}개를 지웠어요`) +
    (last.freedBytes > 0 ? `, ${formatStorageBytes(last.freedBytes)} 확보` : "") +
    (last.needsOfflineCompaction ? ". 그 기기에서 ntpo doctor를 실행하면 파일 크기도 줄어요" : "")
  );
}

/** Why a machine answers slowly; the same order of causes as `presentHostResponsiveness`. */
export function slowCauseKo(
  storage: HostStoragePresentation | null,
  stall: ServerEventLoopStall | undefined,
): string {
  const full = storage === null ? null : storageAlertKo(storage);
  if (full !== null) return full;
  if (stall?.loadAverage !== undefined && stall.loadAverage > stall.cpuCount)
    return `CPU 과부하 (코어 ${stall.cpuCount}개에 부하 ${Math.round(stall.loadAverage)})`;
  return "ntpo가 바쁘거나 멈췄어요. 부하와 저장 용량은 정상이에요";
}

const PRESSURE_KO: ReadonlyArray<
  readonly [RegExp, (part: ReadonlyArray<string | undefined>) => string]
> = [
  [
    /^disk ([\d.]+) GiB free(?: \((\d+)%\))?/u,
    ([, free, percent]) => `${free} GiB${percent === undefined ? "" : `(${percent}%)`} 남음`,
  ],
  [/^memory (\d+)% free/u, ([, free]) => `메모리 ${free}% 남음`],
  [/^CPU (\d+)%/u, ([, used]) => `CPU ${used}% 사용 중`],
  [/^load ([\d.]+) per core/u, ([, load]) => `코어당 부하 ${load}`],
  [
    /^ntpo server stalled (\d+) times .*\(longest ([\d.]+) s\)/iu,
    ([, count, longest]) => `ntpo 서버가 ${count}번 멈췄어요. 가장 길게 ${longest}초`,
  ],
  [/^ntpo server stalled ([\d.]+) s/iu, ([, longest]) => `ntpo 서버가 ${longest}초 멈췄어요`],
];

/** Machines send the reason as an English sentence; wording this client does not know is kept. */
export function pressureReasonKo(message: string): string {
  for (const [pattern, format] of PRESSURE_KO) {
    const match = pattern.exec(message);
    if (match) return format(match);
  }
  return message;
}

export function hostFailureKo(host: string, message: string): string {
  const text = message.trim();
  if (text === "" || text === "host_unavailable" || /\bfetch failed\b/u.test(text))
    return `${host}의 ntpo가 응답하지 않아요. 답을 받기 전에 연결이 끊겼어요.`;
  if (/did not answer .* within \d+s\.?$/u.test(text))
    return `${host}의 ntpo에 연결되지만 바빠서 제때 답하지 못했어요.`;
  return text;
}
