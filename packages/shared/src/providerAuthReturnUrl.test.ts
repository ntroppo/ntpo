import { describe, expect, it } from "vite-plus/test";
import { providerAuthReturnUrl } from "./providerAuthReturnUrl.ts";

describe("provider auth return destinations", () => {
  it.each(["ntpo", "ntpo-dev"])(
    "returns to %s Welcome and the selected settings instance",
    (scheme) => {
      expect(providerAuthReturnUrl(`${scheme}://app/welcome?code=secret#agents:machine-id`)).toBe(
        `${scheme}://app/welcome#agents:machine-id`,
      );
      expect(
        providerAuthReturnUrl(`${scheme}://app/settings/providers?instanceId=work&code=secret`),
      ).toBe(`${scheme}://app/settings/providers?instanceId=work`);
    },
  );
  it.each([
    "ntpo://attacker/welcome",
    "ntpo://app/welcome/../evil",
    "ntpo://app/welcome",
    "t3code://app/welcome",
    "https://attacker.example/welcome",
    // Upstream's hosted app is not a ntpo origin.
    "https://app.t3.codes/welcome", // legacy-name:
  ])("rejects %s", (url) => expect(providerAuthReturnUrl(url)).toBeUndefined());
});
