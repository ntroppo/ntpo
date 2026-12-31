import {
  type EnvironmentConnectionPresentation,
  reconcileSshConnectionPresentation,
} from "@ntpo/client-runtime/connection";

export const preparationKo = {
  connecting: "SSH 호스트에 연결 중",
  checking: "ntpo 런타임 확인 중",
  uploading: "ntpo 런타임 설치 중. 처음에는 몇 분 걸릴 수 있어요.",
  starting: "ntpo 시작 중",
} as const;

/** The Korean counterpart of `connectionProgressLabel`. */
export function connectionProgressKo(
  presented: EnvironmentConnectionPresentation,
  nowMs: number,
): string {
  const connection = reconcileSshConnectionPresentation(presented);
  switch (connection.phase) {
    case "connecting":
    case "reconnecting": {
      if (connection.sshPreparation) return preparationKo[connection.sshPreparation.phase];
      const seconds =
        connection.retryAt == null ? 0 : Math.ceil((connection.retryAt - nowMs) / 1000);
      const retry =
        seconds <= 0
          ? "다시 시도 중"
          : seconds < 60
            ? `${seconds}초 뒤 다시 시도`
            : `${Math.ceil(seconds / 60)}분 뒤 다시 시도`;
      if (connection.unreachable) return `연결할 수 없음, ${retry}`;
      if (connection.retryAt != null) return retry;
      if (connection.stage === "opening") return "연결 여는 중";
      if (connection.stage === "synchronizing") return "동기화 중";
      return connection.phase === "connecting" ? "연결 중" : "다시 연결 중";
    }
    case "connected":
      return "연결됨";
    case "offline":
      return "오프라인";
    case "available":
      return "연결 안 됨";
    case "unsupported":
      return "지원하지 않는 클라이언트";
    case "error":
      return "연결 실패";
  }
}
