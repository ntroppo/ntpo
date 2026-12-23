import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import {
  ALL_ALLOWED,
  createFakeResearch,
  evidenceFixture,
  ok,
  PROJECT_ID,
  SHA_C,
  THREAD_ID,
} from "../fixtures.testkit";
import { expectTextIn, ResearchHarness, researchLocaleScope } from "../harness.testkit";
import { EvidencePanel } from "./EvidencePanel";

describe("observed evidence panel", () => {
  it("renders the run and report snapshots as observed evidence", async () => {
    using _locale = researchLocaleScope("ko");
    const fake = createFakeResearch({
      evidenceList: () =>
        ok({
          evidence: [
            evidenceFixture(),
            evidenceFixture({
              id: "rev_report",
              note: "",
              source: {
                type: "report_version",
                reportId: "rreport_main",
                version: 2,
                sha256: SHA_C,
              },
            }),
          ],
        }),
    });
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <EvidencePanel projectId={PROJECT_ID} threadId={THREAD_ID} />
      </ResearchHarness>,
    );
    const run = screen.getByRole("listitem").filter({ hasText: "71.3%" });
    await expect.element(run).toHaveAttribute("data-evidence-source", "thread_run");
    await expect.element(run.getByText("시드 3개 기준")).toBeVisible();
    await expect.element(run.getByText("실행 성공", { exact: true })).toBeVisible();
    await expect.element(run.getByText("T=4 평균", { exact: true })).toBeVisible();
    const toggle = run.getByText("실행 상세");
    await expect.element(run.getByText("exp/seeds")).not.toBeVisible();
    (toggle.element().closest("summary") as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(run.getByText("exp/seeds")).toBeVisible();
    await expectTextIn(run, "completed");
    await expectTextIn(run, "succeeded");
    await expectTextIn(run, "0123456789ab");
    await userEvent.keyboard("{Space}");
    await expect.element(run.getByText("exp/seeds")).not.toBeVisible();
    const report = screen.getByRole("listitem").filter({ hasText: "보고서 2판" });
    await expectTextIn(report, `SHA-256 ${SHA_C.slice(0, 12)}`);
    expect(screen.container.querySelectorAll("[data-record-kind=observed]")).toHaveLength(2);
  });

  it("leads with the result before the run metadata and wraps long sources in a narrow pane", async () => {
    using _locale = researchLocaleScope("ko");
    const run = evidenceFixture();
    const fake = createFakeResearch({
      evidenceList: () =>
        ok({
          evidence: [
            evidenceFixture({ source: { ...run.source, branch: "feature/" + "x".repeat(80) } }),
          ],
        }),
    });
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <div style={{ width: 228 }}>
          <EvidencePanel projectId={PROJECT_ID} />
        </div>
      </ResearchHarness>,
    );
    const item = screen.getByRole("listitem");
    const result = item.getByText("71.3%", { exact: true });
    await expect.element(result).toBeVisible();
    await item.getByText("실행 상세").click();
    expect(result.element().getBoundingClientRect().top).toBeLessThan(
      item.getByText("completed").element().getBoundingClientRect().top,
    );
    expect(item.element().scrollWidth).toBeLessThanOrEqual(item.element().clientWidth);
  });

  it.each([
    ["failed", "succeeded", "Run failed", "Could not load data after 30 ms"],
    ["completed", "blocked", "Blocked", "Need approval for 20%"],
    ["completed", "failed", "Run failed", "Timeout after 300 ms"],
  ])(
    "keeps the reason visible for %s/%s without inventing a measurement",
    async (runStatus, outcome, warning, summary) => {
      using _locale = researchLocaleScope("en");
      const base = evidenceFixture();
      const entry = evidenceFixture({ source: { ...base.source, runStatus, outcome, summary } });
      const fake = createFakeResearch({ evidenceList: () => ok({ evidence: [entry] }) });
      await using screen = await render(
        <ResearchHarness fake={fake}>
          <EvidencePanel projectId={PROJECT_ID} />
        </ResearchHarness>,
      );
      await expect.element(screen.getByText(warning, { exact: true })).toBeVisible();
      await expect.element(screen.getByText(summary, { exact: true })).toBeVisible();
      await expect.element(screen.getByText("exp/seeds")).not.toBeVisible();
    },
  );

  it.each(["2026-03-05", "p95 32 ms, p99 45 ms", "v2.1.4", "Completed 97%", "Target: 5 s"])(
    "keeps an ambiguous summary intact: %s",
    async (summary) => {
      using _locale = researchLocaleScope("en");
      const entry = evidenceFixture({ source: { ...evidenceFixture().source, summary } });
      const fake = createFakeResearch({ evidenceList: () => ok({ evidence: [entry] }) });
      await using screen = await render(
        <ResearchHarness fake={fake}>
          <EvidencePanel projectId={PROJECT_ID} />
        </ResearchHarness>,
      );
      await expect.element(screen.getByText(summary, { exact: true })).toBeVisible();
    },
  );

  it("links the latest run without a note field, refreshes and retains saved notes", async () => {
    using _locale = researchLocaleScope("ko");
    let evidence = [evidenceFixture({ id: "rev_old" })];
    const fake = createFakeResearch({
      evidenceList: () => ok({ evidence }),
      evidenceLinkRun: (input) => {
        const linked = evidenceFixture({ id: "rev_new", note: input.note ?? "" });
        evidence = [...evidence, linked];
        return ok(linked);
      },
    });
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <EvidencePanel projectId={PROJECT_ID} threadId={THREAD_ID} />
      </ResearchHarness>,
    );
    expect(screen.getByRole("textbox").query()).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "이 대화의 최근 실행 연결" }));
    await vi.waitFor(() =>
      expect(fake.inputsOf("evidenceLinkRun")).toEqual([
        { projectId: PROJECT_ID, threadId: THREAD_ID },
      ]),
    );
    await expect.element(screen.getByText("시드 3개 기준")).toBeVisible();
    await expect
      .element(screen.getByRole("listitem").last())
      .toHaveAttribute("data-evidence-id", "rev_new");
    expect(fake.inputsOf("evidenceList")).toHaveLength(2);
  });

  it("lets a reader inspect saved evidence without permission to link another run", async () => {
    using _locale = researchLocaleScope("en");
    const fake = createFakeResearch({ evidenceList: () => ok({ evidence: [evidenceFixture()] }) });
    await using screen = await render(
      <ResearchHarness fake={fake} permissions={{ ...ALL_ALLOWED, evidenceLinkRun: false }}>
        <EvidencePanel projectId={PROJECT_ID} threadId={THREAD_ID} />
      </ResearchHarness>,
    );
    await expect.element(screen.getByText("시드 3개 기준")).toBeVisible();
    const link = screen.getByRole("button", { name: "Link this thread's latest run" });
    await expect.element(link).toHaveAttribute("aria-disabled", "true");
    link.element().focus();
    await userEvent.keyboard("{Enter}");
    expect(fake.inputsOf("evidenceLinkRun")).toHaveLength(0);
  });
});
