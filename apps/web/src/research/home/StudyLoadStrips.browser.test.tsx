import { EnvironmentId } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import "~/index.css";
import { captureBoard } from "~/research/shell/researchBoard.testkit";
import { render } from "../../../test/render";
import { researchLocaleScope } from "../harness.testkit";
import { StudyRetryStrip, StudyWarningStrip } from "./StudyLoadStrips";
import { formatStudyLoadFailure } from "./useHomeStudies";

vi.mock("~/state/environments", async (original) => ({
  ...(await original<typeof import("~/state/environments")>()),
  useEnvironmentIdentities: () => [{ environmentId: "lab", label: "lab-server" }],
}));

it("counts down to the next attempt, names the device while trying and can be closed", async () => {
  using _locale = researchLocaleScope("ko");
  using _now = vi.spyOn(Date, "now").mockReturnValue(1_000);
  const failures = [
    { environmentId: EnvironmentId.make("lab"), kind: "timeout" as const, detail: "" },
  ];
  const onRetryNow = vi.fn();
  const view = (at: number | null) => (
    <>
      <StudyRetryStrip retrying={{ attempt: 2, at, failures }} onRetryNow={onRetryNow} />
      <StudyWarningStrip
        error={formatStudyLoadFailure(
          failures,
          new Map([[failures[0]!.environmentId, "lab-server"]]),
          true,
        )!}
        loading={false}
        onRetry={() => {}}
      />
    </>
  );
  await using screen = await render(view(6_000));
  const strip = screen.getByRole("group", { name: "다시 시도 중" });
  await expect
    .element(strip)
    .toMatchTextContent(/lab-server · 응답 시간 초과\. 5초 뒤에 다시 시도해요 \(2\/4\)/);
  await captureBoard("retry-waiting");
  await strip.getByRole("button", { name: "지금 시도" }).click();
  expect(onRetryNow).toHaveBeenCalledOnce();
  await screen.rerender(view(null));
  await expect
    .element(strip)
    .toMatchTextContent(/lab-server의 작업을 다시 불러오고 있어요 \(2\/4\)/);
  await expect.element(strip.getByRole("button", { name: "지금 시도" })).not.toBeInTheDocument();
  await page.viewport(390, 700);
  await captureBoard("retry-running-narrow");
  await strip.getByRole("button", { name: "닫기" }).click();
  await expect.element(strip).not.toBeInTheDocument();
});
