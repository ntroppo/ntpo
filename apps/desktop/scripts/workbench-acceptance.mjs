import * as NodeAssert from "node:assert/strict";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import { _electron } from "playwright-core";
import electron from "electron";
import { fixtures } from "./workbench-fixtures.mjs";
import { reviewViewport } from "./workbench-captures.mjs";

const tmp = NodeFS.realpathSync.native(
  NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "ntpo-acceptance-")),
);
const profile = NodePath.join(tmp, "임시 프로필 (1)");
NodeFS.mkdirSync(profile);
const { a, b, corrupt } = fixtures(tmp);
const output = process.env.REVIEW_EVIDENCE;
if (output) NodeFS.mkdirSync(output, { recursive: true });
const binary = process.env.REVIEW_BINARY;
const failures = [];
const checks = {};
let app;
let page;
let runtime;
let stage = "start";
const dbFile = NodePath.join(profile, "review", "review.sqlite");
function database(fn, write = false) {
  NodeAssert.ok(NodeFS.existsSync(dbFile));
  const db = new NodeSqlite.DatabaseSync(dbFile, { readOnly: !write });
  try {
    return fn(db);
  } finally {
    db.close();
  }
}
const button = (name) => page.getByRole("button", { name, exact: true });
const menu = (name) => page.getByRole("menuitem", { name, exact: true });
const settled = () => page.locator('[data-review="workbench"][aria-busy="false"]').waitFor();
const inspector = () => page.locator("[data-review=inspector]");
const notes = () => page.locator("#review-questions");
const reason = () => notes().locator("#review-question-input");
async function openNotes() {
  if (!(await notes().isVisible()))
    await inspector()
      .getByRole("button", { name: /^메모 · 질문/u })
      .click();
  await notes().waitFor();
}
async function compose() {
  await openNotes();
  await notes()
    .getByRole("button", { name: /메모 · 질문 추가/u })
    .click();
}
async function verifyQuestion(text) {
  await openNotes();
  await notes().getByText(text, { exact: false }).first().waitFor();
  await page.keyboard.press("Escape");
  await notes().waitFor({ state: "hidden" });
}
async function snap(name) {
  if (output) await page.screenshot({ path: NodePath.join(output, name + ".png") });
}
function pass(name, details) {
  checks[name] = { status: "PASS", details };
  console.log("PASS", name, JSON.stringify(details));
}
async function bind(win) {
  page = win;
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => failures.push(error.message));
  page.on("request", (req) => {
    if (/^(?:https?|file|wss?):/iu.test(req.url()))
      failures.push("unexpected scheme " + req.url().split(":")[0]);
  });
  await reviewViewport(page);
  await page.locator("[data-review=workbench]").waitFor();
  NodeAssert.match(page.url(), /^ntpo:\/\/app\//u);
  const security = await page.evaluate(() => ({
    offline: window.reviewBridge.offline,
    raw: !!(window.require || window.process || window.desktopBridge),
    external: performance
      .getEntriesByType("resource")
      .some((r) => /^(?:https?|file|wss?):/iu.test(r.name)),
  }));
  NodeAssert.deepEqual(security, { offline: true, raw: false, external: false });
}
async function launch() {
  app = await _electron.launch({
    executablePath: binary || electron,
    args: [
      ...(binary ? [] : [NodePath.resolve(import.meta.dirname, "../dist-electron/boot.cjs")]),
      "--ntpo-offline",
      "--lang=ko-KR",
      "--disable-gpu",
      "--user-data-dir=" + NodePath.join(profile, "userData"),
    ],
    env: {
      ...process.env,
      HOME: profile,
      NTPO_HOME: profile,
      APPDATA: profile,
      USERPROFILE: profile,
      XDG_CONFIG_HOME: profile,
      XDG_CACHE_HOME: profile,
      XDG_DATA_HOME: profile,
      VITE_DEV_SERVER_URL: "",
    },
    timeout: 30000,
  });
  await bind(await app.firstWindow());
  runtime = await app.evaluate(({ app, BrowserWindow, Menu }) => {
    const win = BrowserWindow.getAllWindows()[0];
    const { contextIsolation, sandbox, nodeIntegration } = win.webContents.getLastWebPreferences();
    const items = [];
    function readMenu(menu) {
      for (const item of menu?.items ?? []) {
        if (item.role || item.id) items.push([item.id || item.role, item.accelerator || "native"]);
        if (item.submenu) readMenu(item.submenu);
      }
    }
    readMenu(Menu.getApplicationMenu());
    return {
      // oxlint-disable-next-line ntpo/no-global-process-runtime -- Read the packaged Electron process, not the Playwright driver.
      platform: process.platform,
      // oxlint-disable-next-line ntpo/no-global-process-runtime -- Capture the actual packaged CPU type.
      arch: process.arch,
      app: app.getVersion(),
      packaged: app.isPackaged,
      electron: process.versions.electron,
      abi: process.versions.modules,
      sqlite: process.versions.sqlite,
      preferences: { contextIsolation, sandbox, nodeIntegration },
      menu: items,
    };
  });
  console.log("runtime", JSON.stringify(runtime));
  NodeAssert.equal(runtime.packaged, !!binary);
  NodeAssert.deepEqual(runtime.preferences, {
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
  });
  NodeAssert.ok(runtime.sqlite);
  if (runtime.platform === "darwin") {
    NodeAssert.equal(runtime.arch, "arm64");
    const roles = new Map(runtime.menu);
    for (const item of ["undo", "redo", "copy", "cut", "paste", "selectall"])
      NodeAssert.ok(roles.has(item), item);
    for (const [item, key] of [
      ["review-open", "O"],
      ["review-settings", ","],
      ["quit", "Q"],
      ["close", "W"],
    ])
      NodeAssert.equal(roles.get(item), "Cmd+" + key);
  }
  if (runtime.platform === "win32") NodeAssert.equal(runtime.arch, "x64");
}
async function quit(full = true) {
  const closed = app.waitForEvent("close", { timeout: 25000 });
  await app.evaluate(({ app, BrowserWindow }, full) => {
    if (full) app.quit();
    else BrowserWindow.getAllWindows()[0].close();
  }, full);
  await closed;
  app = undefined;
}
async function pick(paths, shortcut = false) {
  await app.evaluate(({ dialog }, filePaths) => {
    const original = dialog.showOpenDialog;
    dialog.showOpenDialog = async (_window, options) => {
      dialog.showOpenDialog = original;
      if (!options.properties.includes("multiSelections")) throw Error("expected research picker");
      return { canceled: false, filePaths };
    };
  }, paths);
  if (shortcut) await page.keyboard.press(runtime.platform === "darwin" ? "Meta+o" : "Control+o");
  else await button("보고서 열기").click();
  const dialog = page.getByRole("dialog", { name: "가져오기" });
  await dialog.waitFor();
  return dialog;
}
async function importProject(project, shortcut = false) {
  const dialog = await pick([project.report, project.csv], shortcut);
  await dialog.getByText("측정 결과.csv", { exact: true }).waitFor();
  await dialog.getByLabel("이름", { exact: true }).fill(project.name);
  await dialog.getByRole("button", { name: "가져오기", exact: true }).click();
  const paper = page.locator("[data-review=paper]");
  await paper.locator('[data-line="1"]').filter({ hasText: project.name }).waitFor();
  await paper.getByRole("table").first().waitFor();
  await paper.locator(".katex").first().waitFor();
  await settled();
  NodeAssert.equal(
    await paper.locator("script,iframe,object,img[src^='http'],img[src^='file:']").count(),
    0,
  );
  NodeAssert.equal(await page.title(), "ntpo");
  NodeAssert.deepEqual(failures, []);
}
async function table() {
  await page
    .getByRole("button", { name: /^원본 표/u })
    .first()
    .click();
  await page.locator("[data-review=gridbox]").waitFor();
}
async function selected(record, value) {
  if (!(await page.locator("[data-review=gridbox]").isVisible())) await table();
  const bar = page.locator("[data-review=selection]");
  await bar.filter({ hasText: "측정 결과.csv · " + record + "행 · 지연 시간" }).waitFor();
  await page
    .locator('[data-review=gridbox] button[aria-current=true][title="' + value + '"]')
    .waitFor();
}
async function observe(record, value) {
  await page.locator('[data-review=gridbox] button[title="' + value + '"]').click();
  await selected(record, value);
  await button("이 수치 검토").click();
  await settled();
  const source = inspector().locator("[data-review=source]");
  await source.filter({ hasText: record + "행" }).waitFor();
  NodeAssert.equal(await source.getAttribute("title"), value);
  await button("선택 해제").click();
  await source.click();
  await selected(record, value);
  await settled();
}
const firstReason = "배치 8에서 재현됨";
const secondReason = "배치 32만 환경이 다름";
function ledger() {
  return database((db) =>
    db
      .prepare(
        "SELECT p.name AS project, d.body AS question, e.body AS evidence " +
          "FROM rw_questions d JOIN rw_projects p USING(project_id) " +
          "JOIN rw_evidence_refs e ON e.claim_id=d.claim_id AND e.project_id=d.project_id ORDER BY d.rowid",
      )
      .all()
      .map((row) => {
        const question = JSON.parse(row.question);
        const evidence = JSON.parse(row.evidence);
        NodeAssert.equal(evidence.version, question.version);
        NodeAssert.equal(evidence.file, "측정 결과.csv");
        NodeAssert.equal(evidence.locator.column, 2);
        return [row.project, evidence.locator.record, evidence.excerpt, question.body];
      }),
  );
}
const first = [a.name, 2, a.first, firstReason];
const second = [a.name, 3, a.second, secondReason];

async function exerciseEditing(field) {
  await field.fill(firstReason);
  await field.evaluate((input) => {
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "한" }));
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        key: "Enter",
        isComposing: true,
        keyCode: 229,
      }),
    );
    input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "한" }));
  });
  NodeAssert.equal(await field.inputValue(), firstReason);
  NodeAssert.deepEqual(ledger(), []);
  if (process.env.GITHUB_ACTIONS || process.env.REVIEW_TEST_CLIPBOARD === "1") {
    const edit = (action) =>
      app.evaluate(({ BrowserWindow }, action) => {
        BrowserWindow.getAllWindows()[0].webContents[action]();
      }, action);
    await field.focus();
    await edit("selectAll");
    const selection = (start) =>
      page.waitForFunction((start) => {
        const input = document.activeElement;
        return (
          typeof input?.value === "string" &&
          input.selectionStart === start &&
          input.selectionEnd === input.value.length
        );
      }, start);
    await selection(0);
    await edit("copy");
    // End scrolls on macOS. Collapse the selection at its right edge on both platforms.
    await page.keyboard.press("ArrowRight");
    await selection(firstReason.length);
    await edit("paste");
    const check = async (value) =>
      page.waitForFunction((value) => document.activeElement?.value === value, value);
    await check(firstReason + firstReason);
    await edit("undo");
    await check(firstReason);
    await edit("redo");
    await check(firstReason + firstReason);
    await edit("undo");
    await check(firstReason);
    pass("M5-auto", "synthetic composition and native WebContents select/copy/paste/undo/redo");
  } else {
    pass("composition", "synthetic event only, clipboard skipped outside disposable desktop");
  }
}
async function activation() {
  const counts = () =>
    app.evaluate(({ app, ipcMain, BrowserWindow }) => [
      BrowserWindow.getAllWindows().length,
      app.listenerCount("activate"),
      app.listenerCount("before-quit"),
      app.listenerCount("second-instance"),
      ...["ntpo:review-ready", "ntpo:blocked", "ntpo:flushed"].map((key) =>
        ipcMain.listenerCount(key),
      ),
    ]);
  const before = await counts();
  for (let iteration = 0; iteration < 3; iteration++) {
    const closed = page.waitForEvent("close");
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await closed;
    const next = app.waitForEvent("window");
    await app.evaluate(({ app }) => {
      app.emit("activate", {}, false);
      app.emit("activate", {}, false);
    });
    await bind(await next);
    await selected(2, a.first);
    await verifyQuestion(firstReason);
    NodeAssert.deepEqual(await counts(), before);
    NodeAssert.deepEqual(ledger(), [first]);
  }
  pass("M3-auto", {
    cycles: 3,
    windowAndListenerCounts: before,
    events: "BrowserWindow.close and app activate",
  });
}
async function failedSave() {
  database(
    (db) =>
      db.exec(
        "CREATE TRIGGER test_full BEFORE INSERT ON rw_workspace_resume BEGIN SELECT RAISE(ABORT, 'STORE_FULL'); END",
      ),
    true,
  );
  await reason().fill(secondReason);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await page.locator("[data-review=alert]").waitFor();
  NodeAssert.equal(await reason().inputValue(), secondReason);
  await page.keyboard.press("Escape");
  await button("재시도").waitFor();
  await page.getByRole("alert").filter({ hasText: "저장 공간이 부족해요." }).waitFor();
  NodeAssert.deepEqual(ledger(), [first]);
  await snap("retry");
  database((db) => db.exec("DROP TRIGGER test_full"), true);
  NodeAssert.equal(await page.locator("[data-review=alert]").count(), 1);
  await button("재시도").click();
  await button("재시도").waitFor({ state: "hidden" });
  NodeAssert.equal(await page.getByRole("alert").count(), 0);
  await openNotes();
  NodeAssert.equal(await reason().inputValue(), secondReason);
}

try {
  await launch();
  stage = "M6-read";
  await button("보고서 열기").waitFor();
  await snap("first");
  for (const [file, message] of [
    [NodePath.join(tmp, "없는 파일.md"), /파일을 읽을 수 없어요/u],
    [corrupt, /인코딩/u],
  ]) {
    const preview = await pick([file]);
    await preview.getByRole("alert").filter({ hasText: message }).waitFor();
    await page.keyboard.press("Escape");
    await preview.waitFor({ state: "hidden" });
    await settled();
  }
  stage = "M1";
  await importProject(a);
  await snap("markdown");
  const exported = NodePath.join(tmp, "통합 보고서 (1).md");
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, exported);
  await button("검토 메뉴").click();
  await menu("보고서 저장 (Markdown)").click();
  await page.getByText("통합 보고서를 저장했어요.").waitFor();
  NodeAssert.ok(NodeFS.readFileSync(exported, "utf8").includes(a.name));
  pass("M1", { title: a.name, exportBytes: NodeFS.statSync(exported).size });
  stage = "M2";
  await table();
  await observe(2, a.first);
  await compose();
  stage = "M5-auto";
  await exerciseEditing(reason());
  stage = "M2";
  await notes().getByRole("button", { name: "질문 남기기", exact: true }).click();
  await verifyQuestion(firstReason);
  await settled();
  await snap("observation");
  NodeAssert.deepEqual(ledger(), [first]);
  if (runtime.platform === "darwin") {
    stage = "M3";
    await page.keyboard.press("Meta+,");
    await page.getByRole("dialog", { name: "프로젝트 설정" }).waitFor();
    await page.keyboard.press("Escape");
    await settled();
    await activation();
  }
  stage = "M6-write";
  await observe(3, a.second);
  await compose();
  await failedSave();
  pass("M6", "missing file, invalid UTF-8, rejected SQLite write, blocked close, retry");
  stage = "M4";
  // Ask the main process to quit immediately after dispatch, without waiting for the save toast.
  await notes()
    .getByRole("button", { name: "질문 남기기", exact: true })
    .evaluate((node) => node.click());
  await quit();
  NodeFS.renameSync(a.dir, NodePath.join(tmp, "원본 이동"));
  await launch();
  await selected(3, a.second);
  await verifyQuestion(secondReason);
  NodeAssert.deepEqual(ledger(), [first, second]);
  await inspector().locator("[data-review=source]").click();
  await settled();
  await selected(3, a.second);
  await snap("restored");
  pass("M4", { afterMovingOriginals: ledger() });
  stage = "M2-isolation";
  await importProject(b, true);
  await table();
  await observe(2, b.first);
  await openNotes();
  NodeAssert.equal(await notes().getByText(firstReason, { exact: false }).count(), 0);
  await compose();
  const bReason = "프로젝트 2 대조군";
  await reason().fill(bReason);
  await notes().getByRole("button", { name: "질문 남기기", exact: true }).click();
  await verifyQuestion(bReason);
  await settled();
  const expected = [first, second, [b.name, 2, b.first, bReason]];
  NodeAssert.deepEqual(ledger(), expected);
  const results = database((db) => {
    NodeAssert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    NodeAssert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    return [
      "rw_projects",
      "rw_report_versions",
      "rw_version_artifacts",
      "rw_claims",
      "rw_evidence_refs",
      "rw_questions",
    ].map((table) => db.prepare("SELECT count(*) AS n FROM " + table).get().n);
  });
  NodeAssert.deepEqual(results, [2, 2, 4, 3, 3, 3]);
  pass("M2", { ledger: expected, counts: results });
  NodeAssert.deepEqual(failures, []);
  stage = "close";
  await button("검토 홈").click();
  await button("보고서 열기").waitFor();
  await settled();
  await quit(runtime.platform === "darwin");
  NodeAssert.equal(
    database((db) => db.prepare("SELECT count(*) AS n FROM rw_last_open").get().n),
    0,
  );
  if (runtime.platform === "win32") pass("W1", "M1/M2/M4/M6 plus export and exit on window close");
  pass("offline", {
    externalRequests: 0,
    pageErrors: 0,
    manualDock: "NOT RUN",
    manualIME: "NOT RUN",
  });
} catch (error) {
  console.error("FAIL", stage, error.message, failures);
  checks[stage] = { status: "FAIL", error: String(error) };
  if (page && !page.isClosed()) {
    await snap("failure").catch(() => {});
    console.error(
      (
        await page
          .locator("body")
          .innerText()
          .catch(() => "")
      ).slice(0, 850),
    );
  }
  throw error;
} finally {
  if (output)
    NodeFS.writeFileSync(
      NodePath.join(output, "acceptance.json"),
      JSON.stringify({ runtime, checks }, null, 2),
    );
  if (app) {
    // The fault injection may still be active. Discard only this synthetic test window.
    await app.evaluate(({ app }) => app.exit(1)).catch(() => {});
    await app.close().catch(() => {});
  }
  NodeFS.rmSync(tmp, { recursive: true, force: true, maxRetries: 4 });
}
