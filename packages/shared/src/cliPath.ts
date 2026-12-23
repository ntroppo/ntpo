const POSIX_PATH_DELIMITER = ":";

export const POSIX_LOGIN_SHELL_PROBE_TIMEOUT_MS = 10_000;

export const LOGIN_SHELL_RETRY_DELAYS_MS: ReadonlyArray<number> = [30_000, 120_000, 600_000];

const SHELL_DISCOVERY_PENDING_ENV = "NTPO_DESKTOP_SHELL_DISCOVERY_PENDING";

const LOGIN_SHELL_PATH_UNREAD_NOTE =
  "ntpo may not have your login shell's current PATH yet, so it may have searched only the folders it already knew and the standard install folders. If the CLI is installed somewhere else, set its full path as that provider's Binary path under Settings → Providers.";

const withoutTrailingSlash = (entry: string): string => entry.replace(/(?<=.)\/+$/u, "");

export function wellKnownCliDirs(
  platform: NodeJS.Platform,
  home: string | undefined,
): ReadonlyArray<string> {
  if (platform !== "darwin" && platform !== "linux") return [];
  const root = withoutTrailingSlash(home ?? "");
  const perUser = root.startsWith("/") && root !== "/" && !root.includes(POSIX_PATH_DELIMITER);
  return [
    ...(perUser ? [`${root}/.local/bin`, `${root}/.bun/bin`] : []),
    platform === "darwin" ? "/opt/homebrew/bin" : "/home/linuxbrew/.linuxbrew/bin",
    "/usr/local/bin",
  ];
}

export function appendWellKnownCliDirs<Value extends string | null | undefined>(
  pathValue: Value,
  platform: NodeJS.Platform,
  home: string | undefined,
): Value | string {
  if (!pathValue) return pathValue;
  const present = new Set(pathValue.split(POSIX_PATH_DELIMITER).map(withoutTrailingSlash));
  const missing = wellKnownCliDirs(platform, home).filter((directory) => !present.has(directory));
  if (missing.length === 0) return pathValue;
  return [pathValue, ...missing].join(POSIX_PATH_DELIMITER);
}

export const loginShellPathUnread = (env: NodeJS.ProcessEnv): boolean =>
  env[SHELL_DISCOVERY_PENDING_ENV] === "1";

export function withLoginShellPathNote(
  message: string,
  host: { readonly env: NodeJS.ProcessEnv; readonly platform: NodeJS.Platform },
): string {
  const readsLoginShell = host.platform === "darwin" || host.platform === "linux";
  return readsLoginShell && loginShellPathUnread(host.env)
    ? `${message} ${LOGIN_SHELL_PATH_UNREAD_NOTE}`
    : message;
}
