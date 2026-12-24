import { seedReviewSample } from "./workbench-sample.mjs";
import { captureReviewScales, reviewViewport } from "./workbench-captures.mjs";
import { _electron } from "playwright-core";
import electron from "electron";
import * as NodePath from "node:path";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodeAssert from "node:assert/strict";
const tmp = NodeFS.realpathSync.native(
  NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "ntpo-switch-")),
);
const app = await _electron.launch({
  executablePath: process.env.REVIEW_BINARY || electron,
  args: [
    ...(process.env.REVIEW_BINARY
      ? []
      : [NodePath.resolve(import.meta.dirname, "../dist-electron/boot.cjs")]),
    "--lang=ko-KR",
    "--disable-gpu",
    "--user-data-dir=" + tmp,
  ],
  env: {
    ...process.env,
    NTPO_HOME: tmp,
    HOME: tmp,
    APPDATA: tmp,
    XDG_CONFIG_HOME: tmp,
    XDG_DATA_HOME: tmp,
    XDG_CACHE_HOME: tmp,
    VITE_DEV_SERVER_URL: "",
  },
});
try {
  const shell = await app.firstWindow();
  await shell.waitForURL(/^ntpo(?:-dev)?:\/\/app/u, { timeout: 25000 });
  shell.setDefaultTimeout(12000);
  await reviewViewport(shell);
  const capture = async (name) => {
    if (!process.env.REVIEW_CAPTURES) return;
    NodeFS.mkdirSync(process.env.REVIEW_CAPTURES, { recursive: true });
    await shell.evaluate(async () => {
      await document.fonts.ready;
      await Promise.allSettled(
        document
          .getAnimations()
          .filter((a) => a.effect?.getTiming().iterations !== Infinity)
          .map((a) => a.finished),
      );
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    const data = await app.evaluate(async ({ BrowserWindow }) =>
      (await BrowserWindow.getAllWindows()[0].capturePage()).toPNG().toString("base64"),
    );
    NodeFS.writeFileSync(
      NodePath.join(process.env.REVIEW_CAPTURES, name + ".png"),
      Buffer.from(data, "base64"),
    );
  };

  NodeAssert.match(shell.url(), /^ntpo(?:-dev)?:\/\/app/u);
  NodeAssert.equal(await shell.evaluate(() => !!window.desktopBridge), true);
  NodeAssert.equal(app.windows().length, 1);
  const pid = app.process().pid;
  await shell.evaluate(async () => {
    const bridge = window.desktopBridge;
    await bridge.setClientSettings({
      ...(await bridge.getClientSettings()),
      language: "ko",
      onboardingCompletedAt: new Date().toISOString(),
      firstRunPrompts: { computerUse: "later", ntpoclaw: "later" },
    });
    window.location.hash = "/";
  });
  await shell.reload();
  const review = shell.locator('a[data-workspace-link][aria-label="보고서 목록"]').first();
  const home = shell.locator('a[data-workspace-link][href$="/"]').first();
  try {
    await review.waitFor();
    NodeAssert.equal(await home.getAttribute("aria-label"), "새 대화");
    NodeAssert.equal(await review.getAttribute("aria-label"), "보고서 목록");
    await shell.getByRole("region", { name: "Research Loop" }).waitFor();
    await capture("shell");
    await review.click();
    await shell.getByRole("heading", { name: "보고서", exact: true }).waitFor();
    await shell.getByRole("button", { name: "보고서 추가", exact: true }).waitFor();
    NodeAssert.equal(await shell.getByRole("button", { name: /비교 예제/u }).count(), 0);
    // Opposite launch modes must explain the conflict and leave the live store alone.
    const conflict = await app.evaluate(async ({ app, dialog }) => {
      const original = dialog.showMessageBox;
      let message = "";
      dialog.showMessageBox = async (options) => {
        message = options.message;
        return { response: 0 };
      };
      try {
        app.emit("second-instance", {}, ["ntpo", "--ntpo-offline"], "", {});
        await new Promise((resolve) => setImmediate(resolve));
        return message;
      } finally {
        dialog.showMessageBox = original;
      }
    });
    NodeAssert.match(conflict, /일반 모드/u);
    NodeAssert.equal(
      await shell.evaluate(() => !!window.reviewBridge && !!window.desktopBridge),
      true,
    );
    NodeAssert.equal(await shell.locator("[data-review=workbench] aside").count(), 0);
    await home.click();
    const loop = shell.getByRole("region", { name: "Research Loop" });
    const homeButton = (name) => loop.getByRole("button", { name, exact: true });
    await homeButton("일반 작업").click();
    await homeButton("보고서 열기").waitFor({ state: "detached" });
    await homeButton("기존 연구 이어가기").waitFor({ state: "detached" });
    NodeAssert.equal(await loop.getByRole("button", { name: /비교 예제/u }).count(), 0);
    await homeButton("연구 설계").click();
    await homeButton("기존 연구 이어가기").waitFor();
    await homeButton("보고서 열기").waitFor();
    NodeAssert.equal(await loop.getByRole("button", { name: /비교 예제/u }).count(), 0);
    // Existing example links still open saved reviews.
    await seedReviewSample(shell);
    await shell.evaluate(() => {
      window.location.hash = "/review?intent=sample";
    });
    await shell.locator("[data-review=paper]").waitFor();
    const toggle = shell.getByRole("button", { name: "검토 닫기", exact: true });
    const inspector = shell.locator("[data-review=inspector]");
    const more = shell.getByRole("button", { name: "검토 메뉴", exact: true });
    NodeAssert.equal(await toggle.count(), 0);
    await inspector.waitFor({ state: "hidden" });
    await more.click();
    await shell.getByRole("menuitem", { name: "검토", exact: true }).click();
    await inspector.waitFor();
    await toggle.waitFor();
    await toggle.click();
    await inspector.waitFor({ state: "hidden" });
    NodeAssert.equal(await toggle.count(), 0);
    NodeAssert.equal(
      await shell.locator("[data-review=workbench] main [data-review=bar]").count(),
      0,
    );
    const header = shell.locator("[data-review=workbench] [data-workspace-page-header]");
    NodeAssert.equal(await header.count(), 1);
    NodeAssert.equal(await header.locator("[data-review=loop-jump]").count(), 0);
    NodeAssert.equal(await header.getByRole("button", { name: "보고서 닫기" }).count(), 1);
    NodeAssert.equal(await header.getByRole("button", { name: "검토 메뉴" }).count(), 1);
    NodeAssert.equal(
      await shell.locator("[data-workspace-page-header] [data-review=bar]").count(),
      1,
    );
    await header.locator('a[data-workspace-link="current"][title]').waitFor();
    await shell.locator("[data-review=summary-table]").getByText("9 ms", { exact: true }).waitFor();
    const headerReport = shell.locator('a[data-workspace-link][href*="/review/sample-"]').first();
    await capture("reader");
    await home.click();
    await shell.locator("[data-review=paper]").waitFor({ state: "detached" });
    await headerReport.click();
    await shell.locator("[data-review=paper]").waitFor();
    NodeAssert.equal(app.process().pid, pid);
    NodeAssert.equal(
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length),
      1,
    );
    const page = shell;
    const button = (name) => shell.getByRole("button", { name, exact: true });
    await page.locator("[data-review=paper]").evaluate((el) => {
      const node = Array.from(el.childNodes).find((n) => n.textContent.startsWith("R2가"));
      if (!node) throw Error("missing quote");
      const range = document.createRange();
      range.selectNodeContents(node);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
      el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    });
    NodeAssert.equal(await button("주장 만들기").count(), 0);
    NodeAssert.equal(await button("주장 등록").count(), 0);
    await more.click();
    await page.getByRole("menuitem", { name: "검토", exact: true }).click();
    await inspector.waitFor();
    await button("조건 비교 추가").click();
    await button("조건 확인").click();
    await page.getByText(/조건 불일치/).waitFor();
    await home.click();
    await shell.locator("[data-review=paper]").waitFor({ state: "detached" });
    await homeButton("작업 목록 1").click();
    const card = loop
      .locator("[data-review=orbit-card] button[data-review=orbit-action]")
      .filter({ hasText: /비교 조건/ });
    await card.waitFor();
    await shell.locator("[data-review=workbench]").waitFor({ state: "detached" });
    NodeAssert.equal(await loop.locator("[data-review=orbit-card]").count(), 1);
    await homeButton("보고서 열기").waitFor();
    await shell.getByRole("button", { name: "홈 메뉴", exact: true }).click();
    await shell.getByRole("menuitem", { name: "보관함 열기" }).waitFor();
    await shell.keyboard.press("Escape");
    await capture("unified-home");
    await captureReviewScales(shell, "home");
    await card.click();
    await shell.locator("#jump-compare:focus").waitFor();
    NodeAssert.match(shell.url(), /review\/sample-[^?]+\?[^#]*target=/u);
    await page.getByRole("dialog", { name: "조건 비교" }).waitFor();
    await capture("deep-link");
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    NodeAssert.equal(await button("채택").count(), 0);
    NodeAssert.equal(app.windows().length, 1);
    NodeAssert.equal(await shell.locator("[data-review=inspector]").getByRole("tab").count(), 0);
    await button("보고서 닫기").click();
    await shell.locator("[data-review=landing]").waitFor();
    NodeAssert.match(shell.url(), /review\?intent=list/u);
    await shell.getByRole("searchbox", { name: "보고서 검색" }).waitFor();
    await shell.locator("[data-cover=report-cover]").first().waitFor();
    await button("보고서 상세").first().click();
    await shell.locator("[data-review=archive-preview]").waitFor();
    console.log("PASS home to matching comparison via review project deep link");
    console.log(
      "PASS original shell, one window, direct React review route, reader retained across tab changes",
    );
  } catch (e) {
    console.error(shell.url(), (await shell.locator("body").innerText()).slice(0, 600));
    await capture("failure");
    throw e;
  }
} finally {
  await app.close();
  NodeFS.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
}
