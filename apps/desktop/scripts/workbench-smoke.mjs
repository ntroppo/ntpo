import { seedReviewSample } from "./workbench-sample.mjs";
import { captureReviewScales, reviewViewport } from "./workbench-captures.mjs";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeOS from "node:os";
import * as NodeAssert from "node:assert";
import { _electron } from "playwright-core";
import electron from "electron";
const tmp = NodeFS.realpathSync.native(
  NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "ntpo-review-test-")),
);
const dest = process.env.REVIEW_CAPTURES || tmp;
NodeFS.mkdirSync(dest, { recursive: true });
const app = await _electron.launch({
  executablePath: process.env.REVIEW_BINARY || electron,
  args: [
    ...(process.env.REVIEW_BINARY
      ? []
      : [NodePath.resolve(import.meta.dirname, "../dist-electron/boot.cjs")]),
    "--ntpo-offline",
    "--lang=ko-KR",
    "--disable-gpu",
    "--user-data-dir=" + tmp,
    // oxlint-disable-next-line ntpo/no-global-process-runtime -- This standalone Playwright script runs outside Effect.
    ...(process.platform === "linux" && process.env.CI === "true" ? ["--no-sandbox"] : []),
  ],
  env: {
    ...process.env,
    HOME: tmp,
    XDG_CONFIG_HOME: tmp,
    XDG_DATA_HOME: tmp,
    APPDATA: tmp,
    NTPO_HOME: tmp,
    VITE_DEV_SERVER_URL: "",
  },
  timeout: 15000,
});
const failures = [];
try {
  const page = await app.firstWindow({ timeout: 9000 });
  page.setDefaultTimeout(12000);
  const desktop = await reviewViewport(page);
  page.on("pageerror", (e) => failures.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text().slice(0, 200));
  });
  page.on("request", (req) => {
    if (/^https?:/u.test(req.url())) failures.push("external request");
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const openSources = async () => {
    await button("검토 메뉴").click();
    await page.getByRole("menuitem", { name: "자료 보기", exact: true }).click();
  };
  // Offline has no chat home or router. Import the built-in fixture through the
  // normal bridge in the isolated store, then follow its real list destination.
  const openSample = async (statistics) => {
    const title = await seedReviewSample(page, statistics);
    await page.reload();
    const card = page.getByRole("button", { name: title, exact: true });
    await card.click();
    await page.locator("[data-review=paper]").waitFor();
  };
  const snap = async (name) => {
    if (["home", "conditions", "comparable", "checkpoint"].includes(name))
      await captureReviewScales(page, name === "home" ? "offline-home" : name);

    const image = await app.evaluate(async ({ BrowserWindow }) =>
      (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString("base64"),
    );
    NodeFS.writeFileSync(NodePath.join(dest, name + ".png"), Buffer.from(image, "base64"));
  };
  try {
    await button("보고서 열기").waitFor({ timeout: 20000 });
    await page.getByRole("heading", { name: "보고서", exact: true }).waitFor();
    NodeAssert.equal(await page.getByRole("button", { name: /비교 예제/u }).count(), 0);
    NodeAssert.equal(await page.evaluate(() => !!window.desktopBridge), false);
    NodeAssert.equal(await page.evaluate(() => window.reviewBridge.offline), true);
    NodeAssert.equal(
      await page.evaluate(
        () =>
          performance.getEntriesByType("resource").filter((r) => /^https?:/u.test(r.name)).length,
      ),
      0,
    );
    NodeAssert.equal(await page.locator("[data-review=workbench] aside").count(), 0);
    await snap("home");
    await app.evaluate(({ clipboard }) => {
      let copied = "";
      clipboard.writeText = async (s) => {
        copied = s;
      };
      clipboard.readText = async () => copied;
    });
    const probe = NodePath.join(tmp, "probe.md");
    NodeFS.writeFileSync(probe, "# Preview only\n");
    await app.evaluate(({ dialog }, file) => {
      const original = dialog.showOpenDialog;
      let cancelled = false;
      dialog.showOpenDialog = async (_window, options) => {
        if (!options.properties.includes("multiSelections")) throw Error("Unexpected picker");
        if (!cancelled) {
          cancelled = true;
          return { canceled: true, filePaths: [] };
        }
        dialog.showOpenDialog = original;
        return { canceled: false, filePaths: [file] };
      };
    }, probe);
    await button("보고서 열기").click();
    await page.locator('[data-review="workbench"][aria-busy="false"]').waitFor();
    NodeAssert.equal(await page.getByRole("dialog").count(), 0);
    NodeAssert.equal(await page.getByRole("alert").count(), 0);
    await page.keyboard.press("Control+o");
    const confirm = page.getByRole("dialog", { name: "가져오기" });
    await confirm.getByText("probe.md", { exact: true }).waitFor();
    NodeAssert.equal(await confirm.getByLabel("이름", { exact: true }).inputValue(), "probe");
    await button("다시 선택").waitFor();
    await button("가져오기").waitFor();
    NodeAssert.equal(await button("미리보기").count(), 0);
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page.getByText("아직 보고서가 없어요.", { exact: true }).waitFor();
    const start = performance.now();
    await openSample(false);
    const reviewToggle = button("검토 닫기");
    const inspector = page.locator("[data-review=inspector]");
    await inspector.waitFor();
    await reviewToggle.waitFor();
    await reviewToggle.click();
    await inspector.waitFor({ state: "hidden" });
    NodeAssert.equal(await reviewToggle.count(), 0);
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
    await button("검토 메뉴").click();
    await page.getByRole("menuitem", { name: "검토", exact: true }).click();
    await inspector.waitFor();
    await reviewToggle.waitFor();
    const summary = inspector.locator("[data-review=comparison-summary]");
    const notes = () => inspector.getByRole("button", { name: /^메모 · 질문/ }).click();
    const closeDialog = async () => {
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "hidden" });
    };
    await button("조건 비교 추가").waitFor();
    NodeAssert.equal(await inspector.getByRole("tab").count(), 0);
    NodeAssert.equal(await inspector.getByRole("textbox").count(), 0);
    NodeAssert.equal(await inspector.getByRole("combobox").count(), 0);
    NodeAssert.equal(await inspector.getByText(/AI 점검|오프라인/).count(), 0);
    NodeAssert.equal(await inspector.getByRole("button", { name: "저장", exact: true }).count(), 0);
    await button("검토 메뉴").click();
    await page.getByRole("menuitem", { name: "프로젝트 설정" }).click();
    const settings = page.getByRole("dialog", { name: "프로젝트 설정" });
    await settings.getByRole("textbox", { name: "프로젝트 이름" }).waitFor();
    NodeAssert.equal(await settings.getByRole("textbox").count(), 2);
    NodeAssert.equal(await settings.getByRole("checkbox").count(), 0);
    await button("프로젝트 영구 삭제").click();
    NodeAssert.ok(await button("영구 삭제").isDisabled());
    await closeDialog();
    await button("조건 비교 추가").click();
    const comparison = page.getByRole("dialog", { name: "조건 비교 추가" });
    await comparison.getByRole("combobox", { name: "기준", exact: true }).waitFor();
    NodeAssert.equal(await comparison.getByRole("combobox").count(), 2);
    await button("조건 확인").click();
    await summary.filter({ hasText: /조건 불일치/ }).waitFor();
    NodeAssert.equal(await button("채택").count(), 0);
    NodeAssert.strictEqual(await page.getByText(/개선율/).count(), 0);
    await page.locator("[data-review=summary-table]").first().waitFor();
    await openSources();
    await page.getByRole("menuitem", { name: "timings.csv" }).click();
    const csv = page.locator("[data-review=data]");
    await csv.getByRole("table").waitFor();
    NodeAssert.equal(await csv.locator("[data-review=plot]").count(), 0);
    NodeAssert.equal(await csv.getByRole("checkbox").count(), 0);
    const columns = csv.getByRole("button", { name: "표시할 열", exact: true });
    await columns.click();
    const device = csv.getByRole("checkbox", { name: "device", exact: true });
    await device.click();
    NodeAssert.equal(await csv.getByRole("columnheader", { name: "device" }).count(), 0);
    await device.click();
    await csv.getByRole("columnheader", { name: "device" }).waitFor();
    await columns.click();
    await csv.getByRole("button", { name: "그래프", exact: true }).click();
    await csv.locator("[data-review=plot]").waitFor();
    await snap("conditions");
    await button("조건 비교").click();
    await button("조건 질문 작성").click();
    await page.getByRole("dialog", { name: "메모 · 질문" }).waitFor();
    NodeAssert.match(
      await page.getByPlaceholder("질문이나 리뷰 의견을 남겨 주세요").inputValue(),
      /깊이 비용/u,
    );
    await button("질문 남기기").click();
    await page.locator("[data-review=question]").waitFor();
    await closeDialog();
    NodeAssert.equal(await button("보류").count(), 0);
    await notes();
    const thread = page.locator("[data-review=question]").first();
    NodeAssert.equal(await thread.locator("details").count(), 0);
    await button("회신 · 해소").click();
    await page.getByPlaceholder("회신 또는 해소 이유").waitFor();
    await button("회신 · 해소").click();
    await closeDialog();
    await button("다음 실험 계획").click();
    const plan = page.getByRole("dialog", { name: "다음 실험 계획" });
    const fields = plan.getByRole("textbox");
    NodeAssert.equal(await fields.count(), 1);
    NodeAssert.match(await fields.inputValue(), /깊이 비용/u);
    NodeAssert.ok(await button("계획 확정").isEnabled());
    await button("계획 확정").scrollIntoViewIfNeeded();
    await snap("prefill");
    await button("세부 항목 직접 수정").click();
    NodeAssert.equal(await fields.count(), 11);
    for (const field of await fields.all()) NodeAssert.ok((await field.inputValue()).trim());
    await button("세부 항목 닫기").click();
    await button("계획 확정").click();
    await button("Markdown 저장").waitFor();
    await snap("plan");
    await app.evaluate(({ dialog }, dir) => {
      dialog.showSaveDialog = async (_win, opts) => ({
        canceled: false,
        filePath: dir + "/" + opts.defaultPath,
      });
    }, tmp);
    await button("Markdown 저장").click();
    await page.getByText("계획을 저장했어요.").first().waitFor();
    for (let i = 0; i < 60 && !NodeFS.existsSync(NodePath.join(tmp, "next-plan.md")); i++)
      await new Promise((resolve) => setTimeout(resolve, 50));
    NodeAssert.ok(
      NodeFS.readFileSync(NodePath.join(tmp, "next-plan.md"), "utf8").includes("timings.csv"),
    );
    await fields.nth(0).fill("edited");
    NodeAssert.equal(await button("Markdown 저장").count(), 0);
    await button("초안 저장").click();
    await closeDialog();
    await notes();
    await button("질문·근거 복사").click();
    await page.getByText("클립보드에 복사했어요.").waitFor();
    await closeDialog();
    await button("조건 비교").click();
    await button("조건 변경").click();
    await page.getByRole("combobox", { name: "기준", exact: true }).click();
    await page.getByRole("option").nth(2).click();
    await page.getByRole("combobox", { name: "후보", exact: true }).click();
    await page.getByRole("option").nth(3).click();
    await button("조건 확인").click();
    await summary.filter({ hasText: /개선율.*10.0%/ }).waitFor();
    NodeAssert.equal(await button("채택").count(), 0);

    const elapsed = performance.now() - start;
    NodeAssert.ok(elapsed < 90000);
    console.log("PASS R1-R4 demo", Math.ceil(elapsed), "ms");
    await snap("comparable");
    await button("검토 홈").click();
    await page
      .locator("[data-review=orbit-card]")
      .getByText(/비교 조건/)
      .first()
      .waitFor();
    await snap("deck");
    await page.locator('[data-review=orbit-card][aria-selected="true"]').press("Enter");
    await page.locator("#jump-compare:focus").waitFor();
    await closeDialog();
    NodeAssert.equal(await button("채택").count(), 0);
    await button("검토 메뉴").click();
    await page.getByRole("menuitem", { name: "다음 버전 열기", exact: true }).click();
    await page.locator("[data-review=bars]").getByText("19", { exact: true }).waitFor();
    await button("검토 메뉴").click();
    await page.getByRole("menuitem", { name: "변경점 비교", exact: true }).click();
    const changedRow = page.getByRole("dialog").getByRole("row").filter({ hasText: "22.0" });
    await changedRow.getByText("19.0", { exact: true }).waitFor();
    await closeDialog();
    // The follow-up version has no recorded claims. Inspect the original one for the DPI pass.
    await button("검토 메뉴").click();
    await page.getByRole("menuitem", { name: "버전 2", exact: true }).click();
    await page.getByRole("menuitemradio", { name: /^버전 1 ·/u }).click();
    await page.locator("[data-review=bars]").getByText("22", { exact: true }).waitFor();
    await button("검토 메뉴").click();
    await page.getByRole("menuitem", { name: "검토", exact: true }).click();
    await inspector.waitFor();
    const session = await page.context().newCDPSession(page);
    for (const width of [1366, 1920]) {
      for (const zoom of [1, 1.25, 1.5]) {
        const viewport = {
          width: Math.round(width / zoom),
          height: Math.round((width === 1366 ? 768 : 1080) / zoom),
          deviceScaleFactor: zoom,
          mobile: false,
        };
        await session.send("Emulation.setDeviceMetricsOverride", viewport);
        await page.waitForFunction(
          ({ width, height }) => innerWidth === width && innerHeight === height,
          viewport,
        );
        const area = await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          );
          const panes = ["workspace", "content", "inspector"].map((name) =>
            document.querySelector("[data-review=" + name + "]"),
          );
          return {
            width: innerWidth,
            height: innerHeight,
            scale: devicePixelRatio,
            overflow: [document.documentElement, ...panes].map(
              (el) => el.scrollWidth - el.clientWidth,
            ),
            widths: panes.map((el) => el.clientWidth),
          };
        });
        console.log("DPI", width, zoom, JSON.stringify(area));
        NodeAssert.equal(area.scale, zoom);
        NodeAssert.ok(area.widths.every((w) => w > 0));
        NodeAssert.ok(area.overflow.every((x) => x <= 1));
      }
    }
    await session.send("Emulation.clearDeviceMetricsOverride");
    await session.detach();
    await desktop.detach();
    await reviewViewport(page);
    await button("검토 홈").click();
    await page.getByText("최근 프로젝트").waitFor();
    await page.locator('[data-review=orbit-card][aria-selected="true"]').press("Enter");
    await page.locator("[data-review=paper]").waitFor();
    await page
      .getByRole("dialog", { name: "메모 · 질문" })
      .getByText("깊이 비용 조건을 맞춘 결과가 있나요?", { exact: true })
      .waitFor();
    await closeDialog();
    await button("검토 홈").click();
    await page.getByText("최근 프로젝트").waitFor();
    await page.reload();
    await page.getByText("최근 프로젝트").waitFor();
    await button("검토 메뉴").click();
    await page.getByRole("menuitem", { name: "본문 붙여넣어 열기", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "직접 붙여넣기" }).click();
    await page
      .getByRole("dialog")
      .getByPlaceholder("또는 본문을 붙여넣어 주세요")
      .fill(
        '$$x^2$$\n$$\n\\frac{1}{2}\n$$\n근거 문장 $a_1$ 다음\n```mermaid\ngraph LR\n가설 --> 관측\n```\n<script>document.title="BAD"</script>\n![image](https://example.invalid/)\n<img src="https://example.invalid/">',
      );
    await button("미리보기").click();
    await button("가져오기").click();
    await page.locator("[data-review=paper]").waitFor();
    NodeAssert.equal(
      await page.locator("[data-review=paper] img,[data-review=paper] script").count(),
      0,
    );
    NodeAssert.equal(await page.title(), "ntpo");
    await page.locator("[data-review=diagram]").waitFor();
    await page.locator("[data-review=formula] .katex msup").waitFor({ state: "attached" });
    await page.locator("[data-review=formula] .katex .mfrac").waitFor();
    await openSources();
    await page.getByRole("menuitem", { name: "원문 보기", exact: true }).click();
    const paper = page.locator("[data-review=paper]");
    const literal = "근거 문장 $a_1$ 다음";
    await paper.filter({ hasText: literal }).waitFor();
    await paper.focus();
    const selected = await paper.evaluate((node, text) => {
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      for (let child = walker.nextNode(); child; child = walker.nextNode()) {
        const start = child.textContent.indexOf(text);
        if (start === -1) continue;
        const range = document.createRange();
        range.setStart(child, start);
        range.setEnd(child, start + text.length);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        node.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
        return selection.toString();
      }
      throw Error("missing source text");
    }, literal);
    NodeAssert.equal(selected, literal);
    await page.keyboard.press("Shift+F10");
    NodeAssert.equal(await button("주장 등록").count(), 0);
    NodeAssert.equal(await button("주장 만들기").count(), 0);
    NodeAssert.equal(await button("AI에게 묻기").count(), 0);
    NodeAssert.equal(await inspector.isVisible(), false);
    await page.keyboard.press("Escape");
    await openSources();
    await page.getByRole("menuitem", { name: "읽기로 돌아가기", exact: true }).click();
    await page.locator("[data-review=formula] .katex msup").waitFor({ state: "attached" });
    await button("검토 홈").click();
    await page.getByText("최근 프로젝트").waitFor();
    const snapshot = NodePath.join(tmp, "review", "last-execution.json");
    const checked = Date.now();
    const rows = ["running", "waiting", "failed"].map((status, i) => ({
      status,
      title: ["캐시 정책별 응답 시간", "데이터 선별 기준", "빌드 시간 비교"][i],
      projectId: "demo",
      studyId: "task" + i,
      runId: "run",
      environmentId: "demo-host",
      round: i + 1,
      checked,
      updated: new Date(checked).toISOString(),
      primary: false,
      exitCode: i === 2 ? 1 : null,
      approval: i === 1 ? 1 : 0,
      decisions: 0,
      current: i === 1 ? "approval" : "execute",
      nodes: ["design", "approval", "execute", "review"].map((bind, n) => ({
        id: bind,
        label: ["설계", "승인", "로컬 실행", "판단"][n],
        bind,
        status: n === 2 ? "active" : "pending",
        sublabel: !i && n === 2 ? "3/5회" : null,
      })),
    }));
    NodeFS.writeFileSync(snapshot, JSON.stringify(rows));
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload();
    await page.getByText(/확인 당시 실행 중/).waitFor();
    NodeAssert.match(
      await page.locator("[data-review=orbit-card]").first().innerText(),
      /실행 실패/,
    );
    NodeAssert.equal(
      await page.locator("[data-review=orbit-priority] [data-review=orbit-card]").count(),
      2,
    );
    NodeAssert.equal(
      await page
        .locator("[data-review=orbit-card] ellipse,[data-review=loop-jump] ellipse")
        .count(),
      0,
    );
    const recent = page.locator("[data-observation=recent]");
    NodeAssert.equal(await recent.count(), 1);
    NodeAssert.equal(await page.locator("[data-review=orbit-card] li").count(), 0);
    await page.locator('[data-review=orbit-card][aria-selected="true"]').focus();
    await page.getByText(/계획 승인 대기/).waitFor();
    await snap("mixed");
    rows[0].checked -= 301000;
    NodeFS.writeFileSync(snapshot, JSON.stringify(rows));
    await page.reload();
    await page.locator("[data-observation=history]").waitFor();
    NodeAssert.equal(await recent.count(), 0);
    await page.getByRole("button", { name: /^개입 필요/ }).click();
    NodeAssert.equal(await page.locator("[data-review=orbit-card]").count(), 2);
    await openSample(true);
    const result = page.locator("[data-review=result]").first();
    await result.getByText(/조건 불일치/).waitFor();
    NodeAssert.match(await result.innerText(), /완전 사례.*다중 대체/u);
    NodeAssert.match(await result.innerText(), /2018–2022.*2020–2023/u);
    await snap("statistics");
    await closeDialog();
    NodeAssert.equal(await inspector.getByText(/AI 점검|오프라인/).count(), 0);
    await button("검토 메뉴").click();
    await page.getByRole("menuitem", { name: "다음 버전 열기", exact: true }).click();
    await result.getByText(/비교 가능/).waitFor();
    await closeDialog();
    await summary.filter({ hasText: /조건 일치.*차이.*−0.3%p/ }).waitFor();
    await notes();
    await page.getByRole("button", { name: /메모 · 질문 추가/ }).click();
    await page.getByPlaceholder("질문이나 리뷰 의견을 남겨 주세요").fill("동일한 표본인가요?");
    await button("질문 남기기").click();
    await page.locator("[data-review=question]").waitFor();
    await closeDialog();
    await button("메모 · 질문 (1)").waitFor();
    await notes();
    await page.getByText("동일한 표본인가요?", { exact: true }).waitFor();
    await closeDialog();
    await snap("aligned");
    NodeAssert.deepStrictEqual(failures, []);
    console.log("PASS outbound requests 0, Markdown export and version comparison");
    console.log(
      "PASS: offline sample review, conditions, questions, clipboard stub, second pair, reload",
      dest,
    );
  } catch (error) {
    console.error(error);
    console.error(
      await page
        .locator("body")
        .innerText()
        .then((s) => s.slice(-950)),
      failures,
    );
    await snap("failed");
    throw error;
  }
} finally {
  await app.close();
  NodeFS.rmSync(tmp, { force: true, recursive: true });
}
