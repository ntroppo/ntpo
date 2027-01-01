import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import { discoveredVersion, sourceControlConnection } from "./sourceControlDiscovery.logic";

type Auth = Parameters<typeof sourceControlConnection>[0]["auth"];
const auth = (values: {
  status: Auth["status"];
  account?: string;
  detail?: string;
  accounts?: Auth["accounts"];
}): { auth: Auth } => ({
  auth: {
    status: values.status,
    account: Option.fromNullishOr(values.account),
    host: Option.none(),
    detail: Option.fromNullishOr(values.detail),
    ...(values.accounts ? { accounts: values.accounts } : {}),
  },
});

describe("discoveredVersion", () => {
  it("keeps only the version number of what the tool prints", () => {
    expect(discoveredVersion(Option.some("git version 2.50.1.windows.1"))).toBe("2.50.1");
    expect(discoveredVersion(Option.some("gh version 2.108.0 (2026-12-16)"))).toBe("2.108.0");
    expect(discoveredVersion(Option.none())).toBeNull();
  });
});

describe("sourceControlConnection", () => {
  it("names the sign-in the server used, a saved token before the command line login", () => {
    const signedIn = auth({ status: "authenticated", account: "me" });
    expect(sourceControlConnection(signedIn, false)).toMatchObject({ method: { via: "cli" } });
    expect(sourceControlConnection(signedIn, true)).toMatchObject({ method: { via: "token" } });
    expect(
      sourceControlConnection(
        auth({
          status: "authenticated",
          account: "me",
          detail: "Using GH_TOKEN from the server environment; it overrides the account.",
        }),
        false,
      ),
    ).toMatchObject({ method: { via: "environment", variable: "GH_TOKEN" } });
  });

  it("tells a refused token from a missing sign-in and from hosts someone turned off", () => {
    const detail = "GitHub refused the token in GITHUB_TOKEN. Replace it.";
    expect(sourceControlConnection(auth({ status: "unauthenticated", detail }), false)).toEqual({
      state: "failed",
      refused: { via: "environment", variable: "GITHUB_TOKEN" },
      reason: detail,
    });
    expect(sourceControlConnection(auth({ status: "unauthenticated" }), true)).toMatchObject({
      state: "failed",
      refused: { via: "token" },
    });
    expect(sourceControlConnection(auth({ status: "unauthenticated" }), false)).toEqual({
      state: "signed-out",
    });
    const tooOld = "GitHub CLI is too old to report sign-in status. Update `gh` and rescan.";
    expect(sourceControlConnection(auth({ status: "unknown", detail: tooOld }), false)).toEqual({
      state: "outdated",
    });
    const accounts = [{ host: "github.com", account: "me", authenticated: true, active: true }];
    expect(sourceControlConnection(auth({ status: "unauthenticated", accounts }), false)).toEqual({
      state: "off",
    });
  });
});
