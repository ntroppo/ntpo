import * as NodeAssert from "node:assert/strict";
import * as NodePath from "node:path";
import { _electron } from "playwright-core";

// Disposable GitHub runner only. The NSIS updater itself must start the new process.
const { RUNNER_ENVIRONMENT, RUNNER_TEMP, QA_BINARY, QA_TARGET } = process.env;
if (
  process.env.RUNNER_OS !== "Windows" ||
  RUNNER_ENVIRONMENT !== "github-hosted" ||
  !RUNNER_TEMP ||
  !QA_BINARY ||
  !QA_TARGET ||
  !QA_BINARY.startsWith(RUNNER_TEMP + "\\")
) {
  throw new Error("QA upgrades must run in an isolated hosted Windows VM.");
}
const tmp = NodePath.join(RUNNER_TEMP, "ntpo-qa-profile");
const app = await _electron.launch({
  executablePath: QA_BINARY,
  args: ["--disable-gpu", "--lang=ko-KR", "--user-data-dir=" + tmp],
  env: {
    ...process.env,
    NTPO_DISABLE_AUTO_UPDATE: "false",
    NTPO_HOME: tmp,
    VITE_DEV_SERVER_URL: "",
  },
  timeout: 60000,
});
const closed = app.waitForEvent("close", { timeout: 420000 });
try {
  const page = await app.firstWindow();
  await page.waitForURL(/^ntpo(?:-dev)?:\/\/app/u, { timeout: 45000 });
  await page.evaluate(async () => {
    const bridge = window.desktopBridge;
    await bridge.setClientSettings({
      ...(await bridge.getClientSettings()),
      language: "ko",
      onboardingCompletedAt: new Date().toISOString(),
      firstRunPrompts: { computerUse: "later", ntpoclaw: "later" },
    });
    window.location.hash = "/settings/general";
  });
  await page.reload();
  const state = await page.evaluate(() => window.desktopBridge.getUpdateState());
  console.log(
    "Installed version",
    state.currentVersion,
    state.enabled,
    state.status,
    state.installPolicy,
  );
  NodeAssert.equal(state.enabled, true);
  NodeAssert.equal(state.installPolicy, "paused");
  NodeAssert.notEqual(state.currentVersion, QA_TARGET);
  const result = await page.evaluate(() => window.desktopBridge.checkForUpdate());
  console.log(
    "Checked",
    result.checked,
    result.state.status,
    result.state.availableVersion,
    result.state.message,
  );
  await page.waitForFunction(
    async (version) => (await window.desktopBridge.getUpdateState()).availableVersion === version,
    QA_TARGET,
    { timeout: 60000 },
  );
  const button = page
    .getByRole("button", { name: /^(업데이트 및 재시작|Update and Restart)$/u })
    .last();
  await button.scrollIntoViewIfNeeded();
  await page.screenshot({ path: NodePath.join(RUNNER_TEMP, "qa-offer.png") });
  await button.click();
  console.log("Clicked Update and Restart once", QA_TARGET);
  await closed;
  console.log("Original process closed");
} catch (error) {
  const page = app.windows()[0];
  if (page) {
    console.log(
      "Last state",
      await page.evaluate(async () => {
        const { status, errorContext, message } = await window.desktopBridge.getUpdateState();
        return { status, errorContext, message };
      }),
    );
    await page.screenshot({ path: NodePath.join(RUNNER_TEMP, "qa-failure.png") });
  }
  await app.close();
  throw error;
}
