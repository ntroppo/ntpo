export interface PiRuntimeProfile {
  readonly driver: "pi";
  readonly displayName: string;
  readonly defaultBinary: string;
  readonly npmPackage: string;
  readonly nativeUpdateArgs: ReadonlyArray<string>;
  readonly spawnToolNames: ReadonlyArray<string>;
}

export const PI_PROFILE: PiRuntimeProfile = Object.freeze({
  driver: "pi",
  displayName: "Pi",
  defaultBinary: "pi",
  npmPackage: "@earendil-works/pi-coding-agent",
  nativeUpdateArgs: Object.freeze(["update", "--self"]),
  spawnToolNames: Object.freeze(["subagent"]),
});
