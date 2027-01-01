import { expect, it } from "@effect/vitest";

import { isNtpoManagedWorktree } from "./AgentSessionTranscriptCwd.ts";

it("recognizes worktrees made by any ntpo server on the machine", () => {
  const managed = (candidate: string, caseFold = false) =>
    isNtpoManagedWorktree(candidate, "/data/worktrees", caseFold);

  expect(managed("/data/worktrees/repo/wt")).toBe(true);
  expect(managed("/home/me/.ntpo/worktrees/repo/wt")).toBe(true);
  expect(managed("/home/me/.ntpo/desktop/worktrees/repo/wt")).toBe(true);
  expect(managed("C:\\Users\\Me\\.NTPO\\Worktrees\\repo\\wt", true)).toBe(true);

  expect(managed("/home/me/worktrees/repo/wt")).toBe(false);
  expect(managed("/home/me/ntpo/worktrees/repo/wt")).toBe(false);
  expect(managed("/home/me/.ntpo/repos/repo")).toBe(false);
  expect(managed("/home/me/.ntpo-old/worktrees/repo/wt")).toBe(false);
});
