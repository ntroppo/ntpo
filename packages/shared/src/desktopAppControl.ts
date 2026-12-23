import { sha256 } from "@noble/hashes/sha2";

export interface DesktopAppControlAddress {
  readonly address: string;
  readonly directory: string | null;
}

function shortHash(value: string): string {
  return Array.from(sha256(new TextEncoder().encode(value)).slice(0, 12), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/**
 * The state directory is hashed so custom ntpo homes cannot exceed Unix socket
 * path limits.
 */
export function resolveDesktopAppControlAddresses(input: {
  readonly stateDir: string;
  readonly platform: NodeJS.Platform;
  readonly tempDir: string;
  readonly userId: number | undefined;
  readonly joinPath: (...segments: readonly string[]) => string;
}): readonly [DesktopAppControlAddress] {
  const stateHash = shortHash(input.stateDir);
  if (input.platform === "win32") {
    return [{ address: `\\\\.\\pipe\\ntpo-app-${stateHash}`, directory: null }];
  }

  const userKey = input.userId === undefined ? stateHash.slice(0, 12) : input.userId;
  const socketName = `${stateHash}.sock`;
  const maxPathBytes = input.platform === "linux" ? 107 : 103;
  let directory = input.joinPath(input.tempDir, `ntpo-${userKey}`);
  if (new TextEncoder().encode(input.joinPath(directory, socketName)).byteLength > maxPathBytes) {
    directory = input.joinPath("/tmp", `ntpo-${userKey}`);
  }
  return [{ address: input.joinPath(directory, socketName), directory }];
}

export const resolveDesktopAppControlAddress = (
  input: Parameters<typeof resolveDesktopAppControlAddresses>[0],
): DesktopAppControlAddress => resolveDesktopAppControlAddresses(input)[0];
