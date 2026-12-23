import { msg } from "gt-react";
import {
  PROVIDER_SIGN_IN_COMMANDS,
  type ProviderAuthState,
  type ServerProvider,
} from "@ntpo/contracts";

export type WizardNavigation =
  | { readonly kind: "navigate"; readonly step: number }
  | { readonly kind: "blocked"; readonly step: number; readonly error: string };

const IDENTITY_STEP = 1;

// Every flow ends on "Set up": the instance is created when the wizard enters
// that step, which then installs the CLI and signs in where the app can.
const setupStepLabel = msg("Set up", { $context: "Install the provider and sign in" });
export const ADD_PROVIDER_WIZARD_STEPS = [
  msg("Provider"),
  msg("Identity"),
  msg("Config"),
  setupStepLabel,
] as const;

export const setupStepIndex = (steps: readonly string[]) => steps.length - 1;

export type DriverSetupBadge = "signedIn" | "installed" | "missing";

/** Summarizes the snapshots a driver already has on this environment, if any were checked. */
export function summarizeDriverSetupState(
  providers: ReadonlyArray<Pick<ServerProvider, "driver" | "installed" | "status" | "auth">>,
  driver: string,
): DriverSetupBadge | null {
  const checked = providers.filter(
    (provider) => provider.driver === driver && provider.status !== "disabled",
  );
  if (checked.length === 0) return null;
  if (checked.some((provider) => provider.auth.status === "authenticated")) return "signedIn";
  return checked.some((provider) => provider.installed) ? "installed" : "missing";
}

export type ProviderSetupPlan =
  | { readonly kind: "checking" }
  | { readonly kind: "install"; readonly inApp: boolean }
  | { readonly kind: "signedIn" }
  | { readonly kind: "signIn" }
  | { readonly kind: "command"; readonly command: string }
  | { readonly kind: "manual" };

/** What the final wizard step asks for next, from the instance snapshot and its sign-in state. */
export function resolveProviderSetupPlan(input: {
  readonly provider: Pick<ServerProvider, "driver" | "installed" | "auth" | "setup"> | undefined;
  readonly auth: Pick<ProviderAuthState, "phase" | "methods"> | null | undefined;
  readonly authError: string | null;
}): ProviderSetupPlan {
  const { provider, auth } = input;
  if (!provider) return { kind: "checking" };
  const signedIn =
    provider.auth.status === "authenticated" ||
    (provider.auth.status === "unknown" && auth?.phase === "succeeded");
  if (signedIn) return { kind: "signedIn" };
  if (!provider.installed) return { kind: "install", inApp: provider.setup?.canInstall === true };
  const active =
    auth?.phase === "starting" || auth?.phase === "waiting" || auth?.phase === "verifying";
  if (active || provider.setup?.canAuthenticate === true) return { kind: "signIn" };
  const command = PROVIDER_SIGN_IN_COMMANDS[provider.driver];
  return command ? { kind: "command", command } : { kind: "manual" };
}

export interface ProviderIdentityDraft {
  readonly label: string;
  readonly accentColor: string;
  readonly instanceIdOverride: string | null;
}

export { deriveAvailableInstanceId } from "@ntpo/client-runtime/provider-instance-ids";

export function resolveWizardNavigation(
  currentStep: number,
  requestedStep: number,
  stepCount: number,
  validation: {
    readonly instanceIdError: string | null;
    readonly identityStep?: number;
    readonly prerequisite?: {
      readonly step: number;
      readonly error: string | null;
    };
  },
): WizardNavigation {
  const lastStep = Math.max(0, stepCount - 1);
  const targetStep = Math.max(0, Math.min(lastStep, requestedStep));
  const identityStep = validation.identityStep ?? IDENTITY_STEP;
  const prerequisite = validation.prerequisite;

  if (prerequisite?.error && currentStep <= prerequisite.step && targetStep > prerequisite.step) {
    return {
      kind: "blocked",
      step: Math.min(prerequisite.step, lastStep),
      error: prerequisite.error,
    };
  }

  const movesForwardPastIdentity = currentStep <= identityStep && targetStep > identityStep;

  if (movesForwardPastIdentity && validation.instanceIdError !== null) {
    return {
      kind: "blocked",
      step: Math.min(identityStep, lastStep),
      error: validation.instanceIdError,
    };
  }

  return { kind: "navigate", step: targetStep };
}
