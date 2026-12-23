import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeAssert from "node:assert";

// CI desktops may be smaller than the two-pane layout. Use the pilot viewport
// for desktop-only interactions and keep the scale checks below independent.
export async function reviewViewport(page) {
  const session = await page.context().newCDPSession(page);
  const viewport = { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false };
  await session.send("Emulation.setDeviceMetricsOverride", viewport);
  await page.waitForFunction(
    ({ width, height }) => innerWidth === width && innerHeight === height,
    viewport,
  );
  return session;
}

export async function captureReviewScales(page, name) {
  const dest = process.env.REVIEW_CAPTURES;
  if (!dest) return;
  const session = await page.context().newCDPSession(page);
  try {
    for (const zoom of [1, 1.25, 1.5]) {
      const viewport = {
        width: Math.round(1366 / zoom),
        height: Math.round(768 / zoom),
        deviceScaleFactor: zoom,
        mobile: false,
      };
      await session.send("Emulation.setDeviceMetricsOverride", viewport);
      await page.waitForFunction(
        ({ width, height }) => innerWidth === width && innerHeight === height,
        viewport,
      );
      const overflow = await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.allSettled(
          document
            .getAnimations()
            .filter((a) => a.effect?.getTiming().iterations !== Infinity)
            .map((a) => a.finished),
        );
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return Array.from(
          document.querySelectorAll(
            "body, [data-review=workspace], [data-review=inspector], [data-review=content], [data-review=orbit-card], [data-review=bar]",
          ),
        )
          .map((el) => [el.getAttribute("data-review"), el.scrollWidth - el.clientWidth])
          .filter(([, amount]) => amount > 1);
      });
      const { data } = await session.send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: true,
        clip: {
          x: 0,
          y: 0,
          width: viewport.width,
          height: 768 / zoom,
          scale: zoom === 1.5 ? 1366 / (zoom * viewport.width) : 1,
        },
      });
      NodeFS.writeFileSync(
        NodePath.join(dest, name + "-" + Math.round(zoom * 100) + ".png"),
        Buffer.from(data, "base64"),
      );
      NodeAssert.deepStrictEqual(
        overflow,
        [],
        name + " at " + zoom + ": " + JSON.stringify(overflow),
      );
    }
  } finally {
    await session.send("Emulation.clearDeviceMetricsOverride");
    await session.detach();
  }
}
