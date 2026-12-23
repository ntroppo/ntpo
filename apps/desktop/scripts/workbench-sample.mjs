import { span } from "../../../packages/research-workbench-core/src/locators.ts";
import { sampleStudy } from "../../../packages/research-workbench-core/src/sampleStudy.ts";

// Both smoke tests open the shipped sample in a fresh, isolated review store.
// Keep the recorded claim fixture independent of the reader's selection UI.
export async function seedReviewSample(page, statistics = false) {
  const { text } = sampleStudy();
  const quote = text.split("\n").find((line) => line.startsWith("R2가"));
  if (!quote) throw Error("missing sample claim");
  const start = text.indexOf(quote);
  const locator = span(text, start, start + quote.length);
  return page.evaluate(
    async ({ stats, quote, locator }) => {
      const projectId = (stats ? "sample-stats-" : "sample-") + crypto.randomUUID();
      let expectedRevision = 0;
      const call = async (method, input) => {
        const result = await window.reviewBridge.call({
          projectId,
          expectedRevision,
          method,
          input,
          requestId: crypto.randomUUID(),
        });
        if (!result.ok) throw Error(method + " " + result.code);
        expectedRevision = result.revision;
        return result.data;
      };
      const preview = await call("imports.preview", { sample: true, v2: false });
      const version = await call("imports.commit", { handle: preview.id, name: preview.title });
      const file = preview.files.find((entry) => entry.kind === "markdown")?.name;
      if (!file) throw Error("missing report");
      // The statistics fixture already includes a claim and a comparison.
      const resume = { version, file };
      if (!stats) {
        resume.claim = await call("claims.create", {
          version,
          kind: "comparison",
          text: quote,
          source: { file, locator },
        });
        resume.draft = quote;
      }
      await call("projects.saveResume", resume);
      return preview.title;
    },
    { stats: statistics, quote, locator },
  );
}
