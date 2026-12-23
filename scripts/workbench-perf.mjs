import { reviewViewport } from "../apps/desktop/scripts/workbench-captures.mjs";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeOS from "node:os";
import * as NodeModule from "node:module";
import * as NodeAssert from "node:assert/strict";
const desktop = NodePath.resolve(import.meta.dirname, "../apps/desktop");
const fromDesktop = NodeModule.createRequire(NodePath.join(desktop, "package.json"));
const { _electron } = fromDesktop("playwright-core");
const tmp = NodeFS.realpathSync.native(
  NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "ntpo-perf-")),
);
const csv = NodePath.join(tmp, "data.csv"),
  md = NodePath.join(tmp, "report.md");
const n = 100000;
NodeFS.writeFileSync(md, "indexprobe\n" + "Review results. ".repeat(65536).slice(11));
NodeFS.writeFileSync(
  csv,
  "id,value,run,a,b,c,d,e,f,g\n" +
    Array.from({ length: n }, (_, i) =>
      [i, i % 110, "run" + String(i).padStart(6, "0"), 1, 2, 3, 4, 5, 6, 7].join(","),
    ).join("\n"),
);
NodeAssert.equal(NodeFS.statSync(md).size, 1048576);
NodeAssert.ok(NodeFS.statSync(csv).size <= 30 * 1048576);
const sample = { index: [], firstTable: [], filter: [], jump: [] };
const thresholds = { index: 15000, firstTable: 3000, filter: 200, jump: 500 };
let app;
try {
  app = await _electron.launch({
    executablePath: process.env.REVIEW_BINARY || fromDesktop("electron"),
    args: [
      ...(process.env.REVIEW_BINARY ? [] : [NodePath.join(desktop, "dist-electron/boot.cjs")]),
      "--ntpo-offline",
      "--lang=ko-KR",
      "--disable-gpu",
      "--user-data-dir=" + tmp,
    ],
    env: {
      ...process.env,
      HOME: tmp,
      NTPO_HOME: tmp,
      APPDATA: tmp,
      XDG_CONFIG_HOME: tmp,
      XDG_DATA_HOME: tmp,
      XDG_CACHE_HOME: tmp,
      VITE_DEV_SERVER_URL: "",
    },
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(30000);
  await reviewViewport(page);
  const failures = [];
  page.on("pageerror", (e) => failures.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/u.test(r.url())) failures.push("external request");
  });
  await app.evaluate(
    ({ dialog }, filePaths) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths });
    },
    [csv, md],
  );
  await page.locator("[data-review=landing]").waitFor();
  for (let i = 0; i < 30; i++) {
    const name = "benchmark-" + String(i).padStart(2, "0");
    const indexed = await page.evaluate(async (name) => {
      const projectId = "prj-" + name;
      let expectedRevision = 0;
      async function call(method, input = {}) {
        const reply = await window.reviewBridge.call({
          projectId,
          expectedRevision,
          requestId: crypto.randomUUID(),
          method,
          input,
        });
        if (!reply.ok) throw Error(method + " " + reply.code);
        expectedRevision = reply.revision;
        return reply.data;
      }
      const { handle } = await call("imports.choose");
      const start = performance.now();
      const preview = await call("imports.preview", { handle });
      const version = await call("imports.commit", { handle: preview.id, name });
      const hits = await call("search", { query: "indexprobe" });
      if (!hits.some((h) => h.version_id === version)) throw Error("Missing index");
      const cells = await call("search", { query: "run099999" });
      if (!cells.some((h) => h.version_id === version && h.target_id === "csv:data.csv"))
        throw Error("Last CSV record missing");
      const elapsed = performance.now() - start;
      await call("projects.saveResume", { version, file: "data.csv" });
      return elapsed;
    }, name);
    sample.index.push(indexed);
    if (i === 0) await page.reload();
    else await page.getByRole("button", { name: "검토 홈", exact: true }).click();
    const project = page.getByRole("button", { name, exact: true });
    await project.waitFor();
    const times = await project.evaluate(async (el, i) => {
      const next = () => new Promise((r) => requestAnimationFrame(r));
      const wait = async (predicate) => {
        const start = performance.now();
        do {
          await next();
          if (performance.now() - start > 25000)
            throw Error("Timeout " + document.body.innerText.slice(0, 450));
        } while (!predicate());
        await next();
      };
      let start = performance.now();
      el.click();
      if (
        el.getAttribute("data-review") === "orbit-card" &&
        window.matchMedia("(min-width: 64rem)").matches
      ) {
        const action = () => document.querySelector("[data-review=orbit-action]");
        await wait(() =>
          action()
            ?.getAttribute("aria-label")
            ?.startsWith(el.getAttribute("aria-label") + " · "),
        );
        action().click();
      }
      const raw = () =>
        Array.from(document.querySelectorAll("button")).find((b) =>
          b.textContent.includes("원본 표"),
        );
      await wait(() => raw());
      if (raw().getAttribute("aria-expanded") !== "true") raw().click();
      const cells = () => document.querySelectorAll("[data-review=gridbox] td button");
      await wait(
        () =>
          cells().length > 0 &&
          document.querySelector("[data-review=data]").innerText.includes("100000 행"),
      );
      const firstTable = performance.now() - start;
      const input = document.querySelector('input[placeholder="행 필터"]');
      const change = (text) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      };
      const run = 99980 - i * 79;
      start = performance.now();
      change("run" + String(run).padStart(6, "0"));
      await wait(() => cells().length === 10 && Number(cells()[0].textContent) === run);
      const filter = performance.now() - start;
      cells()[1].click();
      await wait(() => document.querySelector("[data-review=gridbox] tr[data-selected=true]"));
      start = performance.now();
      change("");
      await wait(() => {
        const row = document.querySelector("[data-review=gridbox] tr[data-selected=true]"),
          box = document.querySelector("[data-review=gridbox]").getBoundingClientRect();
        if (!row || cells().length <= 10 || Number(row.firstElementChild.textContent) !== run + 2)
          return false;
        const rect = row.getBoundingClientRect();
        return rect.top >= box.top && rect.bottom <= box.bottom + 1;
      });
      return { firstTable, filter, jump: performance.now() - start };
    }, i);
    for (const key of Object.keys(times)) sample[key].push(times[key]);
    console.log(i + 1, JSON.stringify({ index: indexed, ...times }));
  }
  NodeAssert.deepEqual(failures, []);
  for (const [key, values] of Object.entries(sample)) {
    const p95 = values.toSorted((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];
    console.log(key, "p95", p95.toFixed(1), "ms /", thresholds[key], "ms");
    if (p95 > thresholds[key]) process.exitCode = 1;
  }
} finally {
  await app?.close();
  NodeFS.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
}
