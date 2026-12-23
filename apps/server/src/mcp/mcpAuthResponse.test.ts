import { assert, it } from "@effect/vitest";
import { credentialRefusalMessage } from "./mcpAuthResponse.ts";

it("tells a caller with a credential from an earlier server run not to retry in this turn", () => {
  assert.equal(
    credentialRefusalMessage("earlier_server"),
    "NTPO refused this call: this NTPO tool credential is from before the NTPO server restarted or updated, so NTPO tools are unavailable for the rest of this turn. Do not retry this tool in this turn; NTPO installs a fresh credential when a later turn starts while nothing else runs in this conversation and no goal is active.",
  );
});
