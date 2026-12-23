let desktopBearerTokenPromise: Promise<string> | null = null;

export function readDesktopPrimaryBearerToken(): Promise<string | null> {
  if (typeof window === "undefined") {
    return Promise.resolve(null);
  }
  const bridge = window.desktopBridge;
  if (!bridge) {
    return Promise.resolve(null);
  }

  desktopBearerTokenPromise ??= bridge.getLocalEnvironmentBearerToken().catch((error) => {
    desktopBearerTokenPromise = null;
    throw error;
  });
  return desktopBearerTokenPromise;
}

export function __resetDesktopPrimaryAuthForTests(): void {
  desktopBearerTokenPromise = null;
}

export class DesktopStartupError extends Error {}

const retryKey = "ntpo.desktop.bootstrap-retried";
export function canReloadDesktop(): boolean {
  try {
    return window.sessionStorage.getItem(retryKey) === null;
  } catch {
    return false;
  }
}

export function markDesktopRetry(): boolean {
  try {
    window.sessionStorage.setItem(retryKey, "1");
    return true;
  } catch {
    return false;
  }
}

export function clearDesktopRetry(): void {
  try {
    window.sessionStorage.removeItem(retryKey);
  } catch {
    // Storage may be disabled. Manual reconnect still works.
  }
}
