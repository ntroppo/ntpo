import { assert, describe } from "@effect/vitest";
import { createOxlintRuleHarness } from "../test/utils.ts";
const rule = createOxlintRuleHarness("ntpo/research-ui", {
  filename: "apps/web/src/research/Panel.tsx",
});
describe("research-ui", () => {
  rule.valid(
    "allows captions and separate cards",
    '<><Card><time className="text-xs" /></Card><Card /></>',
  );
  rule.invalid("keeps body text readable", '<p className="text-xs">Report</p>', (output) =>
    assert.include(output, "text-reading"),
  );
  rule.invalid(
    "rejects nested cards",
    '<Card><section className="rounded-lg border p-2" /></Card>',
    (output) => assert.include(output, "inner card"),
  );
});
