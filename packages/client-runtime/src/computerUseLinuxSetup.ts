import {
  computerUseReady,
  type ComputerUseGrant,
  type ComputerUseReadiness,
} from "@ntpo/contracts";

export type ComputerUseSetupStatus = "done" | "action" | "waiting" | "limited" | "unavailable";

export interface ComputerUseSetupGuidance {
  readonly kind: "text" | "command";
  readonly text: string;
}

export interface ComputerUseSetupStep {
  readonly id: "session" | "accessibility" | "capture" | "input" | "helper" | "blocker";
  readonly status: ComputerUseSetupStatus;
  readonly title: string;
  readonly detail: string;
  readonly guidance: ReadonlyArray<ComputerUseSetupGuidance>;
}

export interface ComputerUseSetup {
  readonly ready: boolean;
  readonly steps: ReadonlyArray<ComputerUseSetupStep>;
}

const text = (value: string): ComputerUseSetupGuidance => ({ kind: "text", text: value });
const command = (value: string): ComputerUseSetupGuidance => ({ kind: "command", text: value });

const SESSION_NAMES = {
  x11: "an X11 desktop session",
  xwayland: "a Wayland desktop session with XWayland",
  wayland: "a Wayland desktop session",
} as const;

function sessionStep(readiness: ComputerUseReadiness, machine: string): ComputerUseSetupStep {
  const server = readiness.platform?.linux?.displayServer;

  const reached = readiness.input !== "unavailable";
  if (server !== undefined && reached)
    return {
      id: "session",
      status: "done",
      title: "Desktop session",
      detail: "ntpo uses " + SESSION_NAMES[server] + " on " + machine + ".",
      guidance: [],
    };
  if (server !== undefined)
    return {
      id: "session",
      status: "action",
      title: "Desktop session cannot be used",
      detail:
        readiness.reasons[0] ??
        "ntpo found " + SESSION_NAMES[server] + " on " + machine + " but cannot use it.",
      guidance: [],
    };

  return {
    id: "session",
    status: "action",
    title: "No desktop session",
    detail:
      readiness.reasons[0] ?? "ntpo found no desktop session on " + machine + " to see or control.",
    guidance: [
      text(
        "Sign in to a desktop on " +
          machine +
          " and start ntpo from that session, so it shares the session's display and D-Bus.",
      ),
      text(
        "A server without a screen can run computer use inside a virtual display such as Xvfb, with its own D-Bus session and AT-SPI.",
      ),
    ],
  };
}

function accessibilityStep(readiness: ComputerUseReadiness): ComputerUseSetupStep {
  if (readiness.tree === "ready")
    return {
      id: "accessibility",
      status: "done",
      title: "App controls",
      detail: "ntpo can read buttons, fields and menus through AT-SPI.",
      guidance: [],
    };
  if (readiness.tree === "empty")
    return {
      id: "accessibility",
      status: "action",
      title: "App controls",
      detail:
        "AT-SPI answers, but the apps ntpo checked show it no windows. Chrome and Electron apps such as VS Code turn on accessibility only when they start, so quit and reopen apps that were open before computer use started, or open the app you want ntpo to use.",
      guidance: [],
    };

  if (readiness.capture === "noWindow")
    return {
      id: "accessibility",
      status: "waiting",
      title: "App controls",
      detail:
        "Open any app window. ntpo reads app controls through AT-SPI, the Linux accessibility service, and checks it on an open window.",
      guidance: [
        text(
          "If AT-SPI does not answer once a window is open, the next check says how to turn it on.",
        ),
      ],
    };

  if (readiness.grants.accessibility === "granted")
    return {
      id: "accessibility",
      status: "unavailable",
      title: "App controls",
      detail:
        "Cua Driver cannot read this Wayland desktop's screen layout, so agents cannot list or use windows here.",
      guidance: [text("Use an X11 or XWayland session.")],
    };
  return {
    id: "accessibility",
    status: "action",
    title: "Turn on accessibility support",
    detail:
      "ntpo reads app controls through AT-SPI, the Linux accessibility service, and it is not answering in this session.",
    guidance: [
      text(
        "On GNOME, turn on any assistive technology in Settings → Accessibility, or turn on the toolkit accessibility setting:",
      ),
      command("gsettings set org.gnome.desktop.interface toolkit-accessibility true"),
      text("Apps that were already open read this at start, so restart them afterwards."),
      text("If AT-SPI is not installed, install at-spi2-core from your distribution."),
    ],
  };
}

const CONSENT_DETAIL: Partial<Record<ComputerUseGrant, string>> = {
  denied:
    "Screen sharing for NTPO Computer Use was declined. ntpo asks again the next time it checks; choose the screen and allow it.",
  abandoned:
    "The screen sharing dialog closed without an answer. ntpo asks again the next time it checks.",
};

function captureStep(readiness: ComputerUseReadiness): ComputerUseSetupStep {
  const wayland = readiness.platform?.linux?.displayServer === "wayland";
  const consent = readiness.grants.screenCapture;
  if (readiness.capture === "ready")
    return {
      id: "capture",
      status: "done",
      title: "Screen capture",
      detail: "ntpo captured a window and saw real content.",
      guidance: [],
    };
  if (wayland && (consent === "denied" || consent === "abandoned"))
    return {
      id: "capture",
      status: "action",
      title: "Allow screen sharing",
      detail: CONSENT_DETAIL[consent] ?? "",
      guidance: [],
    };
  if (readiness.capture === "pending")
    return {
      id: "capture",
      status: "waiting",
      title: "Screen sharing",

      detail:
        "ntpo has not captured a window yet. On Wayland your desktop asks before any app can see the screen, and some desktops cannot show ntpo a single window at all.",
      guidance: [
        text(
          "If a sharing dialog for NTPO Computer Use is open at that machine, choose the screen or window ntpo should see and allow it. If the dialog offers to remember the choice, keep it on so it does not ask every time.",
        ),
        text(
          "If no dialog appears, this desktop may not support capturing one window." +
            (readiness.tree === "ready" ? " ntpo can still read and use app controls." : ""),
        ),
      ],
    };
  if (readiness.capture === "noWindow")
    return {
      id: "capture",
      status: "waiting",
      title: "Screen capture",
      detail: "There is no open window to check capture with. Open any app window.",
      guidance: [],
    };
  if (readiness.capture === "blank")
    return {
      id: "capture",
      status: "action",
      title: "Screen capture is blank",
      detail:
        "A window capture came back as one solid color. The screen may be locked or turned off, or the desktop may hide windows from capture.",
      guidance: [text("Unlock the screen and keep the app window visible, then check again.")],
    };
  return {
    id: "capture",
    status: "unavailable",
    title: "Screen capture",
    detail: wayland
      ? "This Wayland desktop cannot show ntpo a single window." +
        (readiness.tree === "ready" ? " ntpo can still read and use app controls." : "")
      : "ntpo could not capture a window on this desktop.",

    guidance: wayland
      ? []
      : [
          text(
            "If ntpo reports that no compositing manager runs on this display, start one in that session, such as picom or xcompmgr. GNOME, KDE and most full desktops run their own.",
          ),
          command("setsid xcompmgr >/dev/null 2>&1 &"),
        ],
  };
}

function inputStep(readiness: ComputerUseReadiness): ComputerUseSetupStep | undefined {
  if (readiness.input === "unavailable") return undefined;
  if (readiness.input === "background")
    return {
      id: "input",
      status: "done",
      title: "Input",
      detail: "ntpo can type and click in a window without bringing it to the front.",
      guidance: [],
    };
  const wayland = readiness.platform?.linux?.displayServer === "wayland";

  const controls = !(
    readiness.tree === "unavailable" && readiness.grants.accessibility === "granted"
  );
  return {
    id: "input",
    status: "limited",
    title: "Typing and pointing need the window in front",
    detail:
      (controls ? "ntpo presses buttons and fills fields in the background through AT-SPI. " : "") +
      "Typing keys and clicking at a point bring the window to the front, which a computer use approval has to allow.",
    guidance: wayland
      ? [
          text(
            "Wayland does not let apps send input to a window behind others; this cannot be changed.",
          ),
        ]
      : [
          text(
            "Background typing on X11 needs write access to /dev/uinput, which lets every program you run create input devices. Leave it off unless you need it.",
          ),
        ],
  };
}

function helperStep(
  readiness: ComputerUseReadiness,
  machine: string,
): ComputerUseSetupStep | undefined {
  if (readiness.helper === "authenticated") return undefined;
  if (readiness.helper === "incompatible")
    return {
      id: "helper",
      status: "action",
      title: "Update ntpo",
      detail:
        "This ntpo and its computer use helper speak different versions. Update ntpo on that machine.",
      guidance: [],
    };

  return {
    id: "helper",
    status: "action",
    title: "Computer use helper",
    detail: readiness.reasons[0] ?? "ntpo could not confirm its computer use helper.",
    guidance: [
      text(
        "ntpo checks the helper again shortly. If this stays, restart ntpo on " +
          machine +
          "; if it still fails, reinstall or update ntpo there.",
      ),
    ],
  };
}

const BLOCKERS: Record<ComputerUseReadiness["blockers"][number], string> = {
  screenLocked: "The screen is locked. Unlock it to let the agent continue.",
  noInteractiveDesktop: "ntpo runs outside a desktop session here, so there is no screen to use.",
  otherUserAtConsole: "Another user is signed in at this computer's screen.",
  restartRequired: "A permission changed. Restart ntpo so its helper sees it.",

  accessibilityStale: "Accessibility shows on but the system refuses it. Turn it off and on again.",
};

export function linuxComputerUseSetup(
  readiness: ComputerUseReadiness,
  machine: string,
): ComputerUseSetup {
  const steps: ComputerUseSetupStep[] = [];

  const helper = helperStep(readiness, machine);
  if (helper) steps.push(helper);
  else {
    const session = sessionStep(readiness, machine);
    steps.push(session);

    if (session.status === "done") {
      steps.push(accessibilityStep(readiness), captureStep(readiness));
      const input = inputStep(readiness);
      if (input) steps.push(input);
    }
  }
  for (const blocker of readiness.blockers)
    steps.push({
      id: "blocker",
      status: "action",
      title: "Paused",
      detail: BLOCKERS[blocker],
      guidance: [],
    });
  return { ready: computerUseReady(readiness), steps };
}
