import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import {
  createFakeResearch,
  ok,
  PROJECT_ID,
  reportDocumentFixture,
  researchFails,
  reviewFixture,
} from "../fixtures.testkit";
import { ResearchHarness, researchLocaleScope } from "../harness.testkit";
import { ReportRevisionDiff } from "./ReportRevisionDiff";

it("does not call two versions equal when one of them could not be read", async () => {
  using _locale = researchLocaleScope("ko");
  const doc = reportDocumentFixture();
  const fake = createFakeResearch({
    reportRead: (input) => (input.version === 1 ? researchFails("storage") : ok(doc)),
  });
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <ReportRevisionDiff
        projectId={PROJECT_ID}
        reportId={doc.version.reportId}
        review={reviewFixture()}
        defaultRightVersion={2}
      />
    </ResearchHarness>,
  );
  await expect.element(screen.getByRole("alert")).toBeVisible();
  expect(screen.getByText("두 버전의 본문이 같아요.").query()).toBeNull();
});
