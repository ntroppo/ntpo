import { RelayConnectionTarget } from "@ntpo/client-runtime/connection";
import { EnvironmentId } from "@ntpo/contracts";
import * as Option from "effect/Option";
import { describe, expect, it, vi } from "vite-plus/test";
import { isOnboardingEnvironmentAvailable } from "../../onboarding/targetEnvironment.logic";
import {
  environmentTransportLabel,
  isNtpoConnectUnavailable,
  savedConnectionRouteLabel,
} from "./EnvironmentRow.logic";

vi.mock("@ntpo/shared/ntpoConnect", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@ntpo/shared/ntpoConnect")>()),
  isNtpoConnectEnabled: () => true,
}));

describe("saved Connect presentation when enabled", () => {
  it("preserves relay labels and onboarding availability", () => {
    const environmentId = EnvironmentId.make("saved");
    const entry = {
      target: new RelayConnectionTarget({ environmentId, label: "Saved machine" }),
      profile: Option.none(),
      enabled: true,
    };
    expect(isNtpoConnectUnavailable(entry)).toBe(false);
    expect(isOnboardingEnvironmentAvailable({ entry })).toBe(true);
    expect(savedConnectionRouteLabel(entry)).toBe("ntpo Connect");
    expect(
      environmentTransportLabel({
        entry,
        environmentId,
        label: "Saved machine",
        displayUrl: null,
        relayManaged: true,
        serverConfig: null,
        refusedRouteIds: [],
        connection: { phase: "available", error: null, traceId: null },
      }),
    ).toBe("ntpo Connect");
  });
});
