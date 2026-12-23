type DesktopBuildArch = "arm64" | "x64" | "universal";

const SHARED_NATIVE_UNPACK = "**/node_modules/@transcribe-cpp/**/*.{dylib,so,so.*}";
export const UNIX_ASAR_UNPACK = {
  mac: ["apps/server/dist/client/assets/*.{otf,ttf,woff,woff2,glb}", SHARED_NATIVE_UNPACK],
  linux: [SHARED_NATIVE_UNPACK],
};

export const DESKTOP_FILE_EXCLUSIONS = [
  "!patches",
  "!patches/**/*",
  "!**/node_modules/@cursor/sdk-*/**/*",
  "!apps/desktop/prod-resources/cursor-sdk",
  "!apps/desktop/prod-resources/cursor-sdk/**/*",
  "!apps/desktop/prod-resources/screen-code/quickjs.wasm",
  "!**/node_modules/@anthropic-ai/claude-agent-sdk-*/**/*",
  "!**/*.map",
  "!**/*.d.cts",
  "!apps/desktop/prod-resources/windows-server",
  "!apps/desktop/prod-resources/windows-server/**/*",
  "!apps/desktop/prod-resources/ssh-runtime",
  "!apps/desktop/prod-resources/ssh-runtime/**/*",
  "!apps/desktop/prod-resources/wsl-runtime.tar.gz",
  "!apps/desktop/prod-resources/wsl-runtime.tar.gz.sha256",
  "!apps/desktop/prod-resources/LICENSE-NTPO.txt",
  "!apps/desktop/gnome-extension",
  "!apps/desktop/gnome-extension/**/*",
  "!apps/desktop/prod-resources/cua-driver",
  "!apps/desktop/prod-resources/cua-driver/**/*",
  "!apps/desktop/resources/cua-driver",
  "!apps/desktop/resources/cua-driver/**/*",
  "!apps/desktop/prod-resources/computer-use-helper",
  "!apps/desktop/prod-resources/computer-use-helper/**/*",
  "!apps/desktop/resources/computer-use-helper",
  "!apps/desktop/resources/computer-use-helper/**/*",
  "!apps/desktop/resources/tray",
  "!apps/desktop/resources/tray/**/*",
] as const;
const WINDOWS_PTY_FILE_EXCLUSIONS = [
  "!**/node_modules/node-pty/prebuilds/win32-*/**/*",
  "!**/node_modules/node-pty/third_party/conpty/**/*",
] as const;
export const MAC_FILE_EXCLUSIONS = [...WINDOWS_PTY_FILE_EXCLUSIONS] as const;
export const LINUX_FILE_EXCLUSIONS = [
  ...WINDOWS_PTY_FILE_EXCLUSIONS,
  "!**/node_modules/node-pty/prebuilds/darwin-*/**/*",
] as const;

export function resolveMacFileExclusions(arch?: DesktopBuildArch) {
  if (arch === undefined || arch === "universal") {
    return [...MAC_FILE_EXCLUSIONS];
  }

  const unusedArch = arch === "arm64" ? "x64" : "arm64";
  return [...MAC_FILE_EXCLUSIONS, `!**/node_modules/**/prebuilds/darwin-${unusedArch}/**/*`];
}

export const MAC_UNIVERSAL_SINGLE_ARCH_FILES =
  "**/node_modules/**/{*darwin-{arm64,x64}/**,*.darwin-{arm64,x64}.node}";
