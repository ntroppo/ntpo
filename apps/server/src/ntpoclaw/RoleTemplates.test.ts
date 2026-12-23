import { describe, expect, it } from "@effect/vitest";
import { BUILTIN_PERMISSION_PROFILES, NtpoclawRole } from "@ntpo/contracts";
import {
  NTPOCLAW_LANE_DEFAULTS,
  NTPOCLAW_REPORT_PROTOCOL,
  NTPOCLAW_SUPERVISOR_DELEGATION,
  ntpoclawRoleBrief,
  ntpoclawRoleTemplate,
} from "./RoleTemplates.ts";

describe("ntpoclaw role templates", () => {
  it.each(NtpoclawRole.literals)("%s launches under a built-in profile", (role) => {
    expect(BUILTIN_PERMISSION_PROFILES[ntpoclawRoleTemplate(role).profileId]).toBeDefined();
  });

  it("gives merge authority only to the merge manager and owner-held supervisor", () => {
    const merges = (role: NtpoclawRole) =>
      BUILTIN_PERMISSION_PROFILES[ntpoclawRoleTemplate(role).profileId]!.capabilities.includes(
        "pr.merge",
      );
    expect(merges("merge-manager")).toBe(true);
    expect(merges("domain-manager")).toBe(false);
    expect(merges("issue-sweeper")).toBe(false);
    // The supervisor holds owner but is read-only by its instructions.
    expect(ntpoclawRoleTemplate("supervisor").preamble).toContain("change nothing yourself");
    expect(ntpoclawRoleTemplate("supervisor").preamble).toContain(
      "Start a merge manager only when your own grant allows merging.",
    );
    expect(NTPOCLAW_SUPERVISOR_DELEGATION).toContain(
      'ask the person through ntpo_call {path:"decision.request"} for a merge manager',
    );
  });

  it("states the merge policy and the close-the-issue rule where merges happen", () => {
    const merge = ntpoclawRoleTemplate("merge-manager").preamble;
    expect(merge).toContain("node scripts/merge-pr.ts <pr>");
    expect(merge).toContain("gh pr merge <pr> --admin --squash --match-head-commit <head-sha>");
    expect(merge).toContain("ntpo-ci-result is SUCCESS on its exact current head");
    expect(merge).toContain("Do not rebase or update the branch because dev moved");
    expect(merge).toContain("When ntpo-ci on dev fails, stop merging");
    for (const role of ["merge-manager", "issue-sweeper"] as const)
      expect(ntpoclawRoleTemplate(role).preamble).toContain(
        "After a pull request merges into dev, close each issue it fixes yourself",
      );
    expect(ntpoclawRoleTemplate("issue-sweeper").preamble).toContain("You do not merge");
  });

  it("puts the lane defaults and the shared report protocol between the preamble and the task", () => {
    const brief = ntpoclawRoleBrief("domain-manager", "Ship H4.");
    expect(brief.startsWith(ntpoclawRoleTemplate("domain-manager").preamble)).toBe(true);
    const lane = brief.indexOf(NTPOCLAW_LANE_DEFAULTS);
    expect(lane).toBeGreaterThan(0);
    expect(brief.indexOf(NTPOCLAW_REPORT_PROTOCOL)).toBeGreaterThan(lane);
    for (const kind of ["progress", "needs_input", "completed or failed"])
      expect(brief).toContain("- " + kind + ":");
    expect(brief).toContain("NOT RUN:");
    expect(brief).toContain('ntpo_call {path:"decision.request"}');
    expect(brief.endsWith("Task:\n\nShip H4.")).toBe(true);
  });
});
