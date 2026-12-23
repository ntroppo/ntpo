export const deviceTerminalErrors = {
  terminal: ["내장 터미널을 열 수 없어요.", "Unable to open the built-in terminal."],
  ssh: ["SSH 연결이 끊겼어요. 다시 시도해 주세요.", "SSH connection failed. Try again."],
  host: ["SSH 설정의 별칭을 다시 확인해 주세요.", "Check the alias in SSH config."],
  key: [
    "호스트 키를 확인할 수 없어요. 터미널에서 확인해 주세요.",
    "Verify the host key in your terminal.",
  ],
  auth: ["인증하지 못했어요. SSH 키를 확인해 주세요.", "Check your SSH key."],
  timeout: ["서버 응답 시간이 초과됐어요.", "Host timed out."],
  limit: ["서버 출력이 너무 커요.", "Too much output."],
  busy: ["아직 조회 중이에요. 잠시 후 다시 시도해 주세요.", "Busy. Try again shortly."],
  stale: ["창이 바뀌었어요. 목록을 다시 불러와 주세요.", "Pane changed. Reload sessions."],
  disabled: ["개발 환경에서 SSH가 꺼져 있어요.", "SSH disabled in development."],
  unavailable: ["서버에서 tmux를 찾을 수 없어요.", "tmux unavailable on the host."],
} as const;

/** Opening a terminal is refused only when too many are open; reading a host can be busy. */
export const tooManyTerminals = [
  "터미널이 너무 많이 열려 있어요. 안 쓰는 터미널을 닫고 다시 열어 주세요.",
  "Too many terminals are open. Close some, then open this one again.",
] as const;
