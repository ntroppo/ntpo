import { ResearchError } from "@ntpo/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { Button } from "~/components/ui/button";
import {
  createFakeResearch,
  directionPreviewFixture,
  ok,
  PROJECT_ID,
  SHA_A,
  SHA_B,
} from "../fixtures.testkit";
import { expectTextIn, ResearchHarness, researchLocaleScope } from "../harness.testkit";
import type { DispatchResult, DirectionSendOutcome } from "./directionConsent";
import { useDirectionSend } from "./DirectionConsentDialog";

function Sender(props: {
  readonly dispatch: (context: unknown) => Promise<DispatchResult<string>>;
  readonly onDone: (outcome: DirectionSendOutcome<string>) => void;
}) {
  const direction = useDirectionSend();
  return (
    <>
      <Button
        onClick={() =>
          void direction
            .send({ projectId: PROJECT_ID, context: undefined, dispatch: props.dispatch })
            .then(props.onDone)
        }
      >
        보내기
      </Button>
      {direction.dialog}
    </>
  );
}

describe("direction consent dialog", () => {
  it("shows the exact bytes, then asks again with the new payload after a stale digest", async () => {
    using _locale = researchLocaleScope("ko");
    const previews = [
      directionPreviewFixture(),
      directionPreviewFixture({
        compassRevision: 4,
        payload: {
          format: "ntpo-direction-v1",
          text: 'NTPO_DIRECTION_V1\n{"v":4}\n',
          byteLength: 26,
          sha256: SHA_B,
        },
      }),
    ];
    const fake = createFakeResearch({
      directionContextPreview: () => ok(previews.shift() ?? previews[0]!),
    });
    const sent: unknown[] = [];
    const outcomes: Array<DirectionSendOutcome<string>> = [];
    const dispatch = vi.fn(async (context: unknown): Promise<DispatchResult<string>> => {
      sent.push(context);
      return sent.length === 1
        ? {
            ok: false,
            error: { cause: new ResearchError({ reason: "revision_conflict", message: "" }) },
          }
        : { ok: true, value: "ok" };
    });
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <Sender dispatch={dispatch} onDone={(outcome) => outcomes.push(outcome)} />
      </ResearchHarness>,
    );
    await userEvent.click(screen.getByRole("button", { name: "보내기" }));
    await expect.element(page.getByRole("dialog")).toBeVisible();
    await expect.element(page.getByText("연구 방향을 함께 보낼까요?")).toBeVisible();
    await expectTextIn(page.getByTestId("direction-payload"), "정확도 72%");
    expect(dispatch).not.toHaveBeenCalled();
    await userEvent.click(page.getByTestId("direction-consent-confirm"));
    await expect.element(page.getByText("방향이 바뀌었어요. 새 내용으로 보낼까요?")).toBeVisible();
    await expectTextIn(page.getByTestId("direction-payload"), '{"v":4}');
    await userEvent.click(page.getByTestId("direction-consent-confirm"));
    await vi.waitFor(() => expect(outcomes).toHaveLength(1));
    expect(sent).toEqual([
      { version: 1, records: [], expectedDirectionSha256: SHA_A },
      { version: 1, records: [], expectedDirectionSha256: SHA_B },
    ]);
    expect(outcomes[0]).toMatchObject({ status: "sent", directionSha256: SHA_B });
  });

  it("sends nothing when the dialog is dismissed", async () => {
    using _locale = researchLocaleScope("ko");
    const fake = createFakeResearch({
      directionContextPreview: () => ok(directionPreviewFixture()),
    });
    const outcomes: Array<DirectionSendOutcome<string>> = [];
    const dispatch = vi.fn(async (): Promise<DispatchResult<string>> => ({
      ok: true,
      value: "ok",
    }));
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <Sender dispatch={dispatch} onDone={(outcome) => outcomes.push(outcome)} />
      </ResearchHarness>,
    );
    await userEvent.click(screen.getByRole("button", { name: "보내기" }));
    await userEvent.click(page.getByRole("button", { name: "보내지 않기" }));
    await vi.waitFor(() => expect(outcomes).toEqual([{ status: "cancelled" }]));
    expect(dispatch).not.toHaveBeenCalled();
  });
});
