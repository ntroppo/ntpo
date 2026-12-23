interface RunnerSettings {
  helper: string;
  xvfb: string;
  output: string;
}
interface SandboxProof {
  preference: boolean;
  disabled: boolean;
  renderer: { seccomp: number; noNewPrivs: number; filters: number };
  browser: { filters: number };
}
export function settings(env: NodeJS.ProcessEnv, args: string[]): RunnerSettings;
export const WIZARD_CLOSE_NAME: RegExp;
export function checkDisplay(display?: string): void;
export function mergeConsoleErrors(
  observed: string[],
  cdp: ReadonlyArray<{ text: string; url: string }>,
): string[];
export function verifyProof(proof: {
  sandbox: SandboxProof | null;
  consoleErrors: string[];
  pageErrors: string[];
}): void;
export function isolatedEnvironment(work: string, path: string): Record<string, string>;
export function withWorkspace<T>(
  use: (work: string, env: Record<string, string>) => Promise<T>,
  temp?: string,
): Promise<T>;
export function withPrivateDisplay<T>(
  work: string,
  xvfb: string,
  env: Record<string, string>,
  signal: AbortSignal,
  use: (display: string) => Promise<T>,
): Promise<T>;
export function run(config: RunnerSettings, signal: AbortSignal): Promise<void>;
