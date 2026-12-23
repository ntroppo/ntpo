import { EnvironmentId } from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";

import { pullRequestPanelContext } from "./pullRequestDetail.logic";

describe("pullRequestPanelContext case-insensitive repository match", () => {
  const surface = (number: number, overrides?: { repository?: string }) => ({
    kind: "pull-request" as const,
    id: `pr:${number}`,
    environmentId: EnvironmentId.make("env-a"),
    projectId: "proj-a",
    provider: "github" as const,
    repository: overrides?.repository ?? "ntroppo/ntpo",
    number,
    url: `https://github.com/${overrides?.repository ?? "ntroppo/ntpo"}/pull/${number}`,
  });

  it("matches a thread's own PR when repository casing differs", () => {
    const legacy = {
      projectId: "proj-a",
      repository: "ntroppo/ntpo",
      number: 3,
      url: "https://github.com/ntroppo/ntpo/pull/3",
    };
    const mixedCaseLegacy = {
      ...legacy,
      repository: "Ntroppo/NTPO",
    };
    expect(
      pullRequestPanelContext(
        { projectId: "proj-a", linkedPullRequest: legacy },
        surface(3, { repository: "Ntroppo/NTPO" }),
      ),
    ).toBe("thread");
    expect(
      pullRequestPanelContext(
        { projectId: "proj-a", branchPullRequest: mixedCaseLegacy },
        surface(3),
      ),
    ).toBe("thread");
  });
});
