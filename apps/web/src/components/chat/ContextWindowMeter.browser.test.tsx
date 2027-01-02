import "~/index.css";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import type { ContextWindowSnapshot } from "~/lib/contextWindow";
import { researchLocaleScope } from "../../research/harness.testkit";
import { ContextWindowMeter } from "./ContextWindowMeter";

function snapshot(usedPercentage: number): ContextWindowSnapshot {
  const maxTokens = 200_000;
  const usedTokens = Math.round((maxTokens * usedPercentage) / 100);
  return {
    usedTokens,
    maxTokens,
    inputTokens: usedTokens,
    cachedInputTokens: Math.round(usedTokens * 0.6),
    outputTokens: 1_200,
    reasoningOutputTokens: 0,
    lastUsedTokens: usedTokens,
    totalProcessedTokens: 450_000,
    cost: { amount: 0.42, currency: "USD" },
    compactsAutomatically: true,
    autoCompactThreshold: 180_000,
    remainingTokens: maxTokens - usedTokens,
    usedPercentage,
    remainingPercentage: 100 - usedPercentage,
    updatedAt: "2027-01-02T01:55:00.000Z",
  };
}

describe("ContextWindowMeter", () => {
  it("shows only fullness percentage and compact action without verbose stats", async () => {
    using _locale = researchLocaleScope("ko");
    const onCompact = vi.fn();
    await using screen = await render(
      <ContextWindowMeter usage={snapshot(82)} onCompact={onCompact} />,
      { router: false },
    );

    await userEvent.click(screen.getByRole("button", { name: "대화 문맥: 82% 사용" }));
    await expect.element(page.getByText("대화 문맥")).toBeVisible();
    const pct = page.getByText("82%");
    await expect.element(pct).toBeVisible();
    expect(pct.element().className).toContain("text-warning-foreground");

    expect(page.getByText(/캐시됨/).query()).toBeNull();
    expect(page.getByText(/누적 처리량/).query()).toBeNull();
    expect(page.getByText(/비용/).query()).toBeNull();
    expect(page.getByText(/자동으로 압축/).query()).toBeNull();

    await userEvent.click(page.getByRole("button", { name: "문맥 압축" }));
    expect(onCompact).toHaveBeenCalledOnce();
  });

  it("highlights overloaded context in error color", async () => {
    using _locale = researchLocaleScope("ko");
    await using screen = await render(<ContextWindowMeter usage={snapshot(94)} />, {
      router: false,
    });

    await userEvent.click(screen.getByRole("button", { name: "대화 문맥: 94% 사용" }));
    const pct = page.getByText("94%");
    await expect.element(pct).toBeVisible();
    expect(pct.element().className).toContain("text-error-foreground");
  });

  it("shows unreported message when usage is null", async () => {
    using _locale = researchLocaleScope("ko");
    await using screen = await render(<ContextWindowMeter usage={null} />, { router: false });

    await userEvent.click(screen.getByRole("button", { name: /대화 문맥:/ }));
    await expect.element(page.getByText("아직 사용량이 보고되지 않았어요.")).toBeVisible();
  });
});
