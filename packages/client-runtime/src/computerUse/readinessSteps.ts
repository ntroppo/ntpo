import {
  computerUseReady,
  type ComputerUseCapabilities,
  type ComputerUseGrant,
  type ComputerUseMethod,
  type ComputerUseReadiness,
  type CuaAgentBlock,
  cuaAgentBlockMessage,
  type CuaHostStatus,
  type CuaToolsAvailability,
} from "@ntpo/contracts";

import { linuxComputerUseSetup } from "../computerUseLinuxSetup.ts";

export type ReadinessStepState = "ok" | "pending" | "blocked" | "unsupported" | "unknown";
type GrantId = keyof ComputerUseReadiness["grants"];
type StepId = "grants" | "helper" | "capture" | "tools";
type Blocker = ComputerUseReadiness["blockers"][number];
export interface ReadinessGrantRow {
  readonly grant: GrantId;
  readonly state: ComputerUseGrant;
  readonly status: ReadinessStepState;
  readonly title: string;
  readonly detail: ReadonlyArray<string>;
  readonly isCurrent: boolean;
}
export interface ReadinessStep {
  readonly id: StepId;
  readonly state: ReadinessStepState;
  readonly title: string;
  readonly detail: ReadonlyArray<string>;
  readonly grants: ReadonlyArray<ReadinessGrantRow>;
}

const grantCopy = {
  granted: { state: "ok", detail: "Access granted." },
  pending: {
    state: "pending",
    detail: "Waiting for your answer to the permission request on this computer.",
  },
  denied: {
    state: "blocked",
    detail: "Access denied. Allow this permission in this computer's system settings.",
  },
  abandoned: {
    state: "blocked",
    detail:
      "The permission request closed without an answer. Request access again on this computer.",
  },
  unknown: {
    state: "unknown",
    detail: "Permission has not been checked. Check access on this computer.",
  },
} as const satisfies Record<ComputerUseGrant, { state: ReadinessStepState; detail: string }>;
const helperCopy = {
  authenticated: { state: "ok", detail: "The helper is authenticated." },
  unauthenticated: {
    state: "blocked",
    detail:
      "The helper has not been confirmed yet. Run the readiness check; if it fails, restart ntpo on this computer.",
  },
  incompatible: {
    state: "unsupported",
    detail: "The helper protocol is incompatible. Update ntpo and its helper together.",
  },
} as const satisfies Record<
  ComputerUseReadiness["helper"],
  { state: ReadinessStepState; detail: string }
>;
const captureCopy = {
  ready: { state: "ok", detail: "A real window capture succeeded." },
  blank: {
    state: "blocked",
    detail: "The capture is blank. Check screen capture access and open a visible window.",
  },
  noWindow: {
    state: "pending",
    detail: "No window is available. Open a window on this computer to check capture.",
  },
  pending: { state: "pending", detail: "Waiting for screen capture consent on this computer." },
  unavailable: {
    state: "unsupported",
    detail: "Window capture is unavailable in this desktop session.",
  },
} as const satisfies Record<
  ComputerUseReadiness["capture"],
  { state: ReadinessStepState; detail: string }
>;
const treeCopy = {
  ready: { state: "ok", detail: "A real accessibility tree read succeeded." },
  empty: {
    state: "blocked",
    detail: "The accessibility tree is empty. Open an app with accessible controls.",
  },
  unavailable: {
    state: "unsupported",
    detail: "The accessibility tree is unavailable. Check accessibility access on this computer.",
  },
} as const satisfies Record<
  ComputerUseReadiness["tree"],
  { state: ReadinessStepState; detail: string }
>;
const inputCopy = {
  background: { state: "ok", detail: "Background input is available." },
  foregroundOnly: {
    state: "ok",
    detail: "Input is available only in the foreground; a computer use lease is required.",
  },
  unavailable: { state: "unsupported", detail: "Input is unavailable in this desktop session." },
} as const satisfies Record<
  ComputerUseReadiness["input"],
  { state: ReadinessStepState; detail: string }
>;
const toolsCopy = {
  available: {
    state: "ok",
    detail:
      "Computer use is enabled and the driver is running on this host. Agents can attach the tools.",
  },
  off: { state: "blocked", detail: "Computer use is off. Enable it in this host's settings." },
  unavailable: {
    state: "blocked",
    detail:
      "The driver is not running or attachable on this host. Start computer use on this computer.",
  },
} as const satisfies Record<CuaToolsAvailability, { state: ReadinessStepState; detail: string }>;

const STARTS_WITH_NEXT_TURN =
  "Starts with the next agent turn. ntpo starts the driver when an agent needs it.";

const LINUX_CAPTURE_UNPROVEN =
  "Screen capture is not proven yet. A Wayland desktop may be waiting for consent, or may not capture one window at all.";

const windowsCaptureUnchecked = (machine: string) =>
  `Not checked yet. Turning computer use on in the ntpo desktop app on ${machine} restarts the helper and proves a real window capture.`;

const macCaptureUnchecked = (machine: string) =>
  `Rechecks automatically. ntpo, its helper or this Mac restarted, updated or woke since the last proof, so ntpo proves a real window capture again by itself before an agent next uses computer use on ${machine}.`;
const MAC_HELPER_UNCONFIRMED = {
  state: "pending",
  detail:
    "Rechecks automatically. ntpo confirms its helper by itself before an agent next uses it.",
} as const;
const TREE_UNCHECKED = "The accessibility tree is read by the same check.";

const blockerRemedies = {
  screenLocked: { step: "capture", remedy: "Unlock the screen on this computer." },
  noInteractiveDesktop: {
    step: "capture",
    remedy:
      "Start ntpo from the signed-in desktop, not a service or SSH session (including Windows Session 0).",
  },
  otherUserAtConsole: {
    step: "capture",
    remedy: "Another user is signed in at the console. Switch to the desktop session running ntpo.",
  },
  restartRequired: {
    step: "grants",
    remedy: "Restart the helper or ntpo so the permission grant takes effect.",
  },
  accessibilityStale: {
    step: "grants",
    remedy:
      "macOS shows Accessibility on for NTPO Computer Use but refuses it, usually after an update. In System Settings > Privacy & Security > Accessibility, switch NTPO Computer Use off and on again, then run the check.",
  },
} as const satisfies Record<Blocker, { step: StepId; remedy: string }>;

const windowsRemedies: Partial<Record<Blocker, string>> = {
  screenLocked:
    "Unlock the screen, or answer the Windows security prompt (User Account Control) on this computer. Computer use waits while either is shown.",
};
const WINDOWS_ELEVATED =
  "Apps running as administrator stay out of reach: ntpo never runs its helper as administrator.";

const WINDOWS_APP_CONTROL =
  "If Windows blocked NTPO Computer Use: under your organization's app control policy, ask your administrator to allow it; under Smart App Control, which allows no exceptions, install a signed ntpo release. Then restart ntpo.";

const combine = (states: ReadonlyArray<ReadinessStepState>): ReadinessStepState => {
  for (const state of ["blocked", "unsupported", "unknown", "pending"] as const) {
    if (states.includes(state)) return state;
  }
  return "ok";
};

export function computerUseReadinessSteps({
  readiness,
  platform,
  tools,
  signals,
  machine,
  block,
  failure,
  display,
}: {
  readonly readiness?: ComputerUseReadiness | undefined;
  readonly platform?: CuaHostStatus["platform"] | undefined;
  readonly tools?: CuaToolsAvailability | undefined;
  readonly signals?: ComputerUseCapabilities["signals"] | undefined;

  readonly machine?: string | undefined;

  readonly block?: CuaAgentBlock | undefined;

  readonly failure?: string | undefined;

  readonly display?: CuaHostStatus["display"] | undefined;
}) {
  const noScreen = display?.capability === "unavailable" ? display.reason : undefined;
  const report = platform === "other" ? "unsupported" : readiness ? "reported" : "notReported";
  const unreported = "The helper has not reported readiness yet.";
  const unavailable = {
    state: report === "unsupported" ? "unsupported" : "unknown",
    detail: report === "unsupported" ? "Computer use is unsupported on this platform." : unreported,
  } as const;
  const titles = {
    accessibility:
      platform === "win32" ? "UI Automation" : platform === "linux" ? "AT-SPI" : "Accessibility",
    screenCapture:
      platform === "darwin"
        ? "Screen & System Audio Recording"
        : platform === "win32"
          ? "Screen capture"
          : platform === "linux"
            ? "Screen capture / desktop portal"
            : "Screen capture",
  };
  const linuxUnproven = platform === "linux";
  const grantIds = ["accessibility", "screenCapture"] as const;
  const current = grantIds.find((id) => readiness?.grants[id] !== "granted");
  const grants: ReadinessGrantRow[] = grantIds.map((grant) => {
    const state = readiness?.grants[grant] ?? "unknown";
    return {
      grant,
      state,
      status: readiness ? grantCopy[state].state : unavailable.state,
      title: titles[grant],
      detail: [
        !readiness
          ? unavailable.detail
          : linuxUnproven && grant === "screenCapture" && state === "pending"
            ? LINUX_CAPTURE_UNPROVEN
            : grantCopy[state].detail,
      ],
      isCurrent: grant === current,
    };
  });
  const blockers = (readiness?.blockers ?? []).map((id) => ({
    id,
    ...blockerRemedies[id],
    ...(platform === "win32" && windowsRemedies[id] ? { remedy: windowsRemedies[id] } : {}),
  }));
  const macGrantsOn =
    platform === "darwin" &&
    readiness?.grants.accessibility === "granted" &&
    readiness.grants.screenCapture === "granted";
  const helper = !readiness
    ? unavailable
    : macGrantsOn && readiness.helper === "unauthenticated"
      ? MAC_HELPER_UNCONFIRMED
      : helperCopy[readiness.helper];

  const unconfirmed = readiness !== undefined && readiness.helper !== "authenticated";
  const desktopUnchecked =
    (platform === "win32" || platform === "darwin") && readiness?.capture === "pending";
  const capture = readiness
    ? [
        linuxUnproven && readiness.capture === "pending"
          ? ({ state: "pending", detail: LINUX_CAPTURE_UNPROVEN } as const)
          : desktopUnchecked
            ? ({
                state: "pending",
                detail: (platform === "win32" ? windowsCaptureUnchecked : macCaptureUnchecked)(
                  machine ?? "this computer",
                ),
              } as const)
            : unconfirmed && readiness.capture === "unavailable"
              ? ({
                  state: "unknown",
                  detail: "Window capture is checked once the helper is confirmed.",
                } as const)
              : captureCopy[readiness.capture],
        unconfirmed && readiness.tree === "unavailable"
          ? ({
              state: macGrantsOn ? "pending" : "unknown",
              detail: "The accessibility tree is read once the helper is confirmed.",
            } as const)
          : desktopUnchecked && readiness.tree === "unavailable"
            ? ({ state: "pending", detail: TREE_UNCHECKED } as const)
            : readiness.tree === "unavailable" &&
                readiness.grants.accessibility === "granted" &&
                readiness.platform?.linux !== undefined
              ? ({
                  state: "unsupported",
                  detail: "Accessibility answers, but agents cannot read app controls here.",
                } as const)
              : treeCopy[readiness.tree],
        unconfirmed && readiness.input === "unavailable"
          ? ({
              state: macGrantsOn ? "pending" : "unknown",
              detail: "Input is checked once the helper is confirmed.",
            } as const)
          : inputCopy[readiness.input],
      ]
    : [unavailable];
  const toolsStatus =
    block !== undefined && tools !== "off" && tools !== "available"
      ? ({ state: "blocked", detail: cuaAgentBlockMessage(block) } as const)
      : tools === "available" && unconfirmed
        ? ({
            state: "unknown",
            detail:
              "The driver is running. Whether agents can use computer use is not proven until the helper is confirmed.",
          } as const)
        : tools === "unavailable" && noScreen !== undefined
          ? ({ state: "blocked", detail: noScreen } as const)
          : tools === "unavailable" && failure === undefined
            ? ({ state: "pending", detail: STARTS_WITH_NEXT_TURN } as const)
            : tools === "unavailable"
              ? ({
                  state: "blocked",
                  detail: `${failure} ${toolsCopy.unavailable.detail}`,
                } as const)
              : tools
                ? toolsCopy[tools]
                : ({
                    state: "unknown",
                    detail: "The server has not reported whether agent tools are available yet.",
                  } as const);
  const steps: ReadinessStep[] = [
    {
      id: "grants",
      title: "OS grants",
      state: readiness ? combine(grants.map((row) => row.status)) : unavailable.state,
      detail: [readiness ? "Permissions on the computer running the helper." : unavailable.detail],
      grants,
    },
    {
      id: "helper",
      title: "Helper authenticated",
      state: helper.state,
      detail: [helper.detail],
      grants: [],
    },
    {
      id: "capture",
      title: "Capture and tree ready",
      state: combine(capture.map((part) => part.state)),
      detail: capture.map((part) => part.detail),
      grants: [],
    },
    {
      id: "tools",
      title: "Tools available to the agent",
      state: toolsStatus.state,
      detail: [toolsStatus.detail],
      grants: [],
    },
  ];
  for (const blocker of blockers) {
    const index = steps.findIndex((step) => step.id === blocker.step);
    const step = steps[index];
    if (step)
      steps[index] = { ...step, state: "blocked", detail: [...step.detail, blocker.remedy] };
  }

  const notReady =
    platform === "linux"
      ? [unconfirmed ? 1 : 2]
      : steps.slice(0, 3).flatMap((step, index) => (step.state !== "ok" ? [index] : []));
  for (const [index, reason] of (readiness?.reasons ?? []).entries()) {
    const stepIndex = notReady[Math.min(index, notReady.length - 1)] ?? 2;
    const step = steps[stepIndex];
    if (step && reason.trim()) steps[stepIndex] = { ...step, detail: [...step.detail, reason] };
  }
  const helperStep = steps[1];
  if (helperStep) {
    const signalDetail = (["humanInput", "privateMode"] as const).map((signal) => {
      const label = signal === "humanInput" ? "Human input detection" : "Private mode detection";
      return `${label}: ${signals?.[signal] ?? "not reported"}.`;
    });
    steps[1] = {
      ...helperStep,
      detail: [
        ...helperStep.detail,
        ...signalDetail,
        "Neither detection signal gates computer use, and a person typing does not pause admitted work.",
      ],
    };
  }
  const linux = readiness?.platform?.linux;
  const captureStep = steps[2];
  if (platform === "linux" && linux && captureStep)
    steps[2] = {
      ...captureStep,
      detail: [...captureStep.detail, `Linux display server: ${linux.displayServer}.`],
    };
  if (platform === "win32" && readiness) {
    const [, helperNow, captureNow] = steps;

    const neverRan =
      readiness.helper !== "authenticated" &&
      readiness.capture !== "ready" &&
      readiness.tree !== "ready";
    if (helperNow && neverRan)
      steps[1] = { ...helperNow, detail: [...helperNow.detail, WINDOWS_APP_CONTROL] };
    if (captureNow) steps[2] = { ...captureNow, detail: [...captureNow.detail, WINDOWS_ELEVATED] };
  }
  return {
    ready: readiness !== undefined && computerUseReady(readiness) && tools === "available",

    startsWithNextTurn:
      readiness !== undefined &&
      computerUseReady(readiness) &&
      tools === "unavailable" &&
      failure === undefined &&
      noScreen === undefined &&
      block === undefined,

    rechecksWithNextTurn:
      macGrantsOn &&
      readiness !== undefined &&
      readiness.capture === "pending" &&
      readiness.blockers.length === 0 &&
      tools !== "off" &&
      failure === undefined &&
      noScreen === undefined &&
      block === undefined,
    report,
    steps,
    blockers,

    linuxSetup:
      platform === "linux" && readiness !== undefined
        ? linuxComputerUseSetup(readiness, machine ?? "this computer")
        : undefined,
  } as const;
}

type PlatformMethods = Record<ComputerUseMethod, "supported" | { readonly unsupported: string }>;
const protocolMethods = {
  capabilities: "supported",
  permissions: "supported",
  listWindows: "supported",
  observe: "supported",
  watch: "supported",
  unwatch: "supported",
  click: "supported",
  doubleClick: "supported",
  rightClick: "supported",
  typeText: "supported",
  pressKey: "supported",
  scroll: "supported",
  drag: "supported",
  setValue: "supported",
  performAction: "supported",
} as const satisfies PlatformMethods;

export const COMPUTER_USE_PLATFORM_PARITY = {
  darwin: protocolMethods,
  win32: protocolMethods,
  linux: {
    ...protocolMethods,

    watch: { unsupported: "The Linux helper does not watch for safety signals yet." },
    unwatch: { unsupported: "The Linux helper does not watch for safety signals yet." },
  },
} as const satisfies Record<"darwin" | "win32" | "linux", PlatformMethods>;
