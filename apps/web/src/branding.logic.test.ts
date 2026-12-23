import { describe, expect, it } from "vite-plus/test";
import {
  formatAppDisplayName,
  resolveWebAppStageLabel,
  resolveWindowTitle,
} from "./branding.logic";

describe("window title", () => {
  it("uses the current thread and project in web and desktop titles", () => {
    const input = {
      appDisplayName: "ntpo (Beta)",
      projectTitle: " Project ",
      threadTitle: " Thread ",
    };
    expect(resolveWindowTitle({ ...input, desktop: false })).toBe("Project / Thread - ntpo (Beta)");
    expect(resolveWindowTitle({ ...input, desktop: true })).toBe("Project / Thread");
    expect(resolveWindowTitle({ ...input, projectTitle: null, desktop: true })).toBe("Thread");
    expect(resolveWindowTitle({ ...input, threadTitle: " ", desktop: false })).toBe("ntpo (Beta)");
  });
  it("leads the screen reader title with the thread's status, then thread, then project", () => {
    const input = {
      appDisplayName: "ntpo (Beta)",
      projectTitle: "Project",
      threadTitle: "Thread",
    };
    const working = { threadStatus: "Working" };
    expect(resolveWindowTitle({ ...input, screenReader: working, desktop: true })).toBe(
      "Working: Thread - Project",
    );
    expect(resolveWindowTitle({ ...input, screenReader: working, desktop: false })).toBe(
      "Working: Thread - Project - ntpo (Beta)",
    );
    expect(
      resolveWindowTitle({ ...input, screenReader: { threadStatus: null }, desktop: true }),
    ).toBe("Thread - Project");
  });
  it("names hosted builds by the channel the release workflow sets, and dev builds Dev", () => {
    const name = (env: Parameters<typeof resolveWebAppStageLabel>[0]) =>
      formatAppDisplayName({ baseName: "NTPO", stageLabel: resolveWebAppStageLabel(env) });
    expect(name({ VITE_HOSTED_APP_CHANNEL: "latest", DEV: false })).toBe("ntpo");
    expect(name({ VITE_RELEASE_CHANNEL: "dev", DEV: false })).toBe("ntpo (Dev)");
    expect(name({ DEV: true })).toBe("ntpo (Dev)");
    expect(name({ VITE_RELEASE_CHANNEL: "preview", DEV: false })).toBe("ntpo (Beta)");
  });
});
