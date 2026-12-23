import { EnvironmentId, type ServerSelfUpdateCapability } from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  buildAppTab,
  buildRuntimesTab,
  countUpdateTab,
  collectServerUpdateTargets,
  selectedRows,
  updateButtonLabel,
  type UpdateEverythingMachine,
} from "./updateEverything.logic";

const sshTarget = { alias: "mini", hostname: "mini.local", username: "dev", port: 22 };

function machine(
  id: string,
  serverVersion: string,
  selfUpdate: ServerSelfUpdateCapability | undefined,
  overrides: Partial<UpdateEverythingMachine> = {},
): UpdateEverythingMachine {
  return {
    environmentId: EnvironmentId.make(id),
    label: id,
    serverConfig: {
      environment: {
        environmentId: EnvironmentId.make(id),
        label: id,
        platform: { os: "linux", arch: "x64" },
        serverVersion,
        capabilities: {
          repositoryIdentity: true,
          ...(selfUpdate ? { serverSelfUpdate: selfUpdate } : {}),
          ...(selfUpdate === "desktop-managed" ? { desktopAppUpdate: true } : {}),
        },
      },
      settings: { continueThreadsAfterServerUpdate: false },
    },
    connected: true,
    hostedByThisApp: false,
    savedSshTarget: null,
    canMaintain: true,
    updateState: { status: "idle" },
    ...overrides,
  };
}

function withoutDesktopControl(base: UpdateEverythingMachine): UpdateEverythingMachine {
  return {
    ...base,
    serverConfig: {
      ...base.serverConfig!,
      environment: {
        ...base.serverConfig!.environment,
        capabilities: { repositoryIdentity: true, serverSelfUpdate: "desktop-managed" },
      },
    },
  };
}

describe("collectServerUpdateTargets", () => {
  it("updates saved SSH runtimes now, or with this app when it restarts", () => {
    const machines = [
      machine("ssh", "0.0.40", undefined, { savedSshTarget: sshTarget }),
      machine("manual", "0.0.40", undefined),
      machine("service", "0.0.40", "boot-service"),
    ];
    const baseline = collectServerUpdateTargets(
      machines.map((entry) => ({ ...entry, savedSshTarget: null })),
      "0.0.50",
    );
    const withApp = collectServerUpdateTargets(machines, "0.0.50", true);
    const withoutApp = collectServerUpdateTargets(machines, "0.0.50", false);
    expect(withApp.skipped.map((entry) => entry.reason)).toEqual([
      "updates with this app after it restarts",
      "needs a manual update",
    ]);
    expect(withApp.sshRuntimes).toEqual([]);
    expect(withoutApp.skipped.map((entry) => entry.reason)).toEqual(["needs a manual update"]);
    expect(withoutApp.sshRuntimes).toEqual([
      {
        environmentId: EnvironmentId.make("ssh"),
        label: "ssh",
        target: sshTarget,
        fromVersion: "0.0.40",
        targetVersion: "0.0.50",
      },
    ]);
    expect(withApp.targets).toEqual(baseline.targets);
    expect(withoutApp.targets).toEqual(baseline.targets);
  });
  it("updates remote servers that can move to the target and names every skipped one", () => {
    const { targets, skipped } = collectServerUpdateTargets(
      [
        machine("this-app", "0.0.40", "desktop-managed", { hostedByThisApp: true }),
        machine("service", "0.0.40", "boot-service"),
        machine("preview-service", "0.0.49-preview.20261001.3", "boot-service"),
        machine("other-desktop", "0.0.49-preview.20261001.3", "desktop-managed"),
        machine("offline", "0.0.40", "boot-service", { connected: false }),
        machine("never-connected", "0.0.40", "boot-service", { serverConfig: null }),
        machine("no-scope", "0.0.40", "boot-service", { canMaintain: false }),
        machine("busy", "0.0.40", "boot-service", {
          updateState: {
            status: "running",
            stage: "downloading",
            fromVersion: "0.0.40",
            targetVersion: "0.0.50",
          },
        }),
        machine("current", "0.0.50", "boot-service"),
        machine("current-offline", "0.0.50", "boot-service", { connected: false }),
        machine("manual", "0.0.40", undefined),
        withoutDesktopControl(machine("wsl-backend", "0.0.40", "desktop-managed")),
      ],
      "0.0.50",
    );

    expect(targets.map((target) => [target.serverLabel, target.targetVersion])).toEqual([
      ["service", "0.0.50"],
      ["other-desktop", "0.0.50"],
    ]);
    expect(skipped.map((entry) => [entry.label, entry.reason])).toEqual([
      ["preview-service", "on the preview channel"],
      ["offline", "not connected"],
      ["never-connected", "not connected"],
      ["no-scope", "no permission"],
      ["busy", "already updating"],
      ["manual", "needs a manual update"],
      ["wsl-backend", "update ntpo on that machine"],
    ]);
  });
});

const id = (value: string) => EnvironmentId.make(value);

describe("buildAppTab", () => {
  it("counts the local update once and shows waits only on the local environment", () => {
    const tab = buildAppTab({
      local: {
        environmentId: id("local"),
        currentVersion: "1.0.0",
        version: "1.1.0",
      },
      localMachines: [
        { environmentId: id("wsl"), label: "WSL" },
        { environmentId: id("local"), label: "Local" },
      ],
      servers: [],
      sshRuntimes: [],
      skipped: [],
      runningThreads: (environmentId) => (environmentId === id("local") ? 2 : 5),
    });
    expect(tab.rows.find((row) => row.id === "local")?.environmentId).toBe(id("local"));
    expect(tab.rows.find((row) => row.environmentId === id("wsl"))?.runningThreads).toBe(0);
    expect(tab.rows.find((row) => row.environmentId === id("local"))?.runningThreads).toBe(2);
    expect(selectedRows(tab, new Set())).toHaveLength(1);
    expect(countUpdateTab(tab)).toBe(1);
  });
  it("names every app-hosted environment while selecting the local update only once", () => {
    const tab = buildAppTab({
      local: {
        environmentId: id("local"),
        currentVersion: "1.0.0",
        version: "1.1.0",
      },
      localMachines: [
        { environmentId: id("local"), label: "Laptop" },
        { environmentId: id("wsl"), label: "Laptop WSL" },
      ],
      servers: [],
      sshRuntimes: [],
      skipped: [],
      runningThreads: () => 0,
    });
    expect(tab.rows.map((row) => row.label)).toEqual(["Laptop", "Laptop WSL"]);
    expect(selectedRows(tab, new Set()).map((row) => row.kind)).toEqual(["local"]);
  });
  const server = (name: string) => ({
    environmentId: id(name),
    serverLabel: name,
    selfUpdate: "boot-service" as const,
    targetVersion: "0.0.231-preview.20261023.1",
    fromVersion: "0.0.228-preview.20261020.1",
  });

  it("lists remote servers and SSH runtimes first and this Mac last", () => {
    const tab = buildAppTab({
      local: {
        environmentId: id("this-mac"),
        currentVersion: "0.0.228-preview.20261020.1",
        version: "0.0.231-preview.20261023.1",
      },
      servers: [server("mac-studio"), server("windows-mini")],
      sshRuntimes: [
        {
          environmentId: id("build"),
          label: "build",
          target: sshTarget,
          fromVersion: "0.0.228-preview.20261020.1",
          targetVersion: "0.0.231-preview.20261023.1",
        },
      ],
      skipped: [{ environmentId: id("offline"), label: "offline-vm", reason: "not connected" }],
      runningThreads: (environmentId) => (environmentId === "mac-studio" ? 2 : 0),
    });

    expect(tab.rows.map((row) => [row.kind, row.label])).toEqual([
      ["server", "mac-studio"],
      ["server", "windows-mini"],
      ["ssh-runtime", "build"],
      ["local", "ntpo on this Mac"],
    ]);
    expect(tab.rows.at(-1)?.detail).toBe("Restarts last");
    expect(tab.rows.find((row) => row.label === "mac-studio")?.runningThreads).toBe(2);
    expect(tab.skipped.map((machine) => machine.reason)).toEqual(["not connected"]);
  });

  it("names a desktop-managed server's own feed instead of a version it cannot know", () => {
    const tab = buildAppTab({
      local: null,
      servers: [{ ...server("studio-app"), selfUpdate: "desktop-managed" }],
      sshRuntimes: [],
      skipped: [],
      runningThreads: () => 0,
    });
    expect(tab.rows[0]).toMatchObject({
      detail: "Desktop app · updates itself",
      toVersion: null,
    });
  });
});

describe("selection", () => {
  it("counts only the checked rows that can run, and labels the button with that count", () => {
    const tab = buildRuntimesTab({
      providerMachines: [
        { environmentId: id("a"), label: "a", providers: ["Claude"] },
        { environmentId: id("b"), label: "b", providers: ["Codex", "Claude"] },
      ],
    });
    expect(tab.rows.map((row) => [row.id, row.selectable])).toEqual([
      ["providers:a", true],
      ["providers:b", true],
    ]);
    const selected = selectedRows(tab, new Set(["providers:a"]));
    expect(selected.map((row) => row.id)).toEqual(["providers:b"]);
    expect(updateButtonLabel(selected.length)).toBe("Update 1");
    expect(updateButtonLabel(0)).toBe("Update");
  });
});
