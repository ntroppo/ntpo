/** The names a service manager knows one install by. */
export interface BootServiceNames {
  readonly unitFile: string;
  readonly launchdLabel: string;
}

export const BOOT_SERVICE_NAMES: BootServiceNames = {
  unitFile: "ntpo.service",
  // Distinct from the desktop app's bundle id (org.ntroppo.ntpo), so launchd
  // and TCC records never collide.
  launchdLabel: "org.ntroppo.ntpo.service",
};

/** Only `ntpo update` still reads this; the release update removal takes it out with that command. */
export const LEGACY_BOOT_SERVICE_NAMES: BootServiceNames = {
  unitFile: "ntpo.service",
  launchdLabel: "si.ntpo.service",
};

export const OLD_BOOT_SERVICE_NAMES: ReadonlyArray<BootServiceNames> = [
  { unitFile: "t3code.service", launchdLabel: "com.t3tools.t3code.service" },
];
