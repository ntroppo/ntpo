import { createMemoryHistory } from "@tanstack/react-router";
import { describe, expect, it } from "vite-plus/test";

import { isLaunchLanding, LAUNCH_PATH, openLaunchRoute } from "./launchRoute";
import { resolveFirstRunDecision } from "./onboarding/firstRun.logic";

function launchAt(entry: string, options = { hostedStatic: false }) {
  const history = createMemoryHistory({ initialEntries: [entry] });
  openLaunchRoute(history, options);
  return history;
}

describe("openLaunchRoute", () => {
  it("opens Home when a launch, restart, or update starts at the app root", () => {
    const history = launchAt("/");
    expect(LAUNCH_PATH).toBe("/");
    expect(history.location.pathname).toBe("/");
    expect(history.length).toBe(1);
  });

  it("opens a bare Home route whatever query the root carried", () => {
    expect(launchAt("/?from=update#top").location.href).toBe("/");
  });

  it("opens a deep link as asked", () => {
    for (const entry of [
      "/fleet",
      "/env-1/thread-1",
      "/env-1/thread-1?prompt=hi",
      "/draft/d-1",
      "/new?prompt=hi",
    ]) {
      expect(launchAt(entry).location.href).toBe(entry);
    }
  });

  it("leaves later visits to the root on Home", () => {
    const history = launchAt("/");
    history.push("/");
    expect(history.location.pathname).toBe("/");
  });

  it("keeps the hosted app on its own landing", () => {
    expect(launchAt("/", { hostedStatic: true }).location.pathname).toBe("/");
  });
});

describe("isLaunchLanding", () => {
  it("lets first-run setup open from where a launch lands", () => {
    expect(isLaunchLanding(launchAt("/").location.pathname)).toBe(true);
    expect(isLaunchLanding(launchAt("/", { hostedStatic: true }).location.pathname)).toBe(true);
  });

  it("never takes over a page opened by a direct link", () => {
    expect(isLaunchLanding("/fleet")).toBe(false);
    expect(isLaunchLanding("/settings/general")).toBe(false);
    expect(isLaunchLanding("/env-1/thread-1")).toBe(false);
  });
});

describe("launch landing rule", () => {
  const evidence = {
    enabled: true,
    hydrated: true,
    bootstrapped: true,
    authoritative: true,
    workspaceAuthoritative: true,
    workspaceProvenanceAuthoritative: true,
    catalogReady: true,
    serverConfigAvailable: true,
    projectCount: 0,
    threadCount: 0,
  };

  it("lands a user who finished or skipped setup on Home", () => {
    const landed = launchAt("/").location.pathname;
    const { decision } = resolveFirstRunDecision({
      ...evidence,
      completed: true,
      workspaceFresh: true,
    });
    expect(decision).toBe("app");
    expect(landed).toBe("/");
  });

  it("hands a first launch on a fresh workspace to the setup wizard", () => {
    const landed = launchAt("/").location.pathname;
    const { decision } = resolveFirstRunDecision({
      ...evidence,
      completed: false,
      workspaceFresh: true,
    });
    expect(decision).toBe("wizard");
    expect(isLaunchLanding(landed)).toBe(true);
  });
});
