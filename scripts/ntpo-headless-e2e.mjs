import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeEvents from "node:events";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeModule from "node:module";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeProcess from "node:process";
import * as NodeURL from "node:url";
import * as NodeTimersPromises from "node:timers/promises";

export const WIZARD_CLOSE_NAME = /^(?:Close|닫기|건너뛰기|설정 마치기)$/u;

export function checkDisplay(display = "") {
  if (/:0*1(?:\.\d+)?$/.test(display.trim())) throw new Error("Refusing display :1");
}

export function settings(env, args) {
  checkDisplay(env.DISPLAY);
  if (args.some((arg) => /^--no-sandbox(?:=|$)/.test(arg)))
    throw new Error("Refusing --no-sandbox");
  if (args.length !== 1 || args[0].startsWith("-"))
    throw new Error("Usage: node scripts/ntpo-headless-e2e.mjs NEW_OUTPUT_DIRECTORY");
  for (const key of ["NTPO_LINUX_SANDBOX_HELPER", "NTPO_XVFB"]) {
    if (!env[key] || !NodePath.isAbsolute(env[key]))
      throw new Error(`${key} must name an absolute executable path`);
  }
  return {
    helper: env.NTPO_LINUX_SANDBOX_HELPER,
    xvfb: env.NTPO_XVFB,
    output: NodePath.resolve(args[0]),
  };
}

export function isolatedEnvironment(work, path) {
  return {
    PATH: path,
    HOME: NodePath.join(work, "home"),
    NTPO_HOME: NodePath.join(work, "ntpo"),
    XDG_CONFIG_HOME: NodePath.join(work, "config"),
    XDG_DATA_HOME: NodePath.join(work, "data"),
    XDG_CACHE_HOME: NodePath.join(work, "cache"),
    XDG_STATE_HOME: NodePath.join(work, "state"),
    XDG_RUNTIME_DIR: NodePath.join(work, "run"),
    TMPDIR: NodePath.join(work, "tmp"),
    XDG_SESSION_TYPE: "x11",
    LANG: "C.UTF-8",
    XAUTHORITY: NodePath.join(work, "xauth"),
    DBUS_SESSION_BUS_ADDRESS: "unix:path=" + NodePath.join(work, "run", "dbus"),
  };
}

function authRecord() {
  const field = (data) => {
    const size = Buffer.alloc(2);
    size.writeUInt16BE(data.length);
    return Buffer.concat([size, data]);
  };
  return Buffer.concat([
    Buffer.from([255, 255]),
    field(Buffer.alloc(0)),
    field(Buffer.alloc(0)),
    field(Buffer.from("MIT-MAGIC-COOKIE-1")),
    field(NodeCrypto.randomBytes(16)),
  ]);
}

async function displayNumber(child, signal) {
  let line = "";
  for await (const chunk of child.stdout) {
    signal.throwIfAborted();
    line += chunk.toString();
    if (line.length > 16) throw new Error("Invalid Xvfb display number");
    if (!line.includes("\n")) continue;
    if (!/^\d+\n$/.test(line)) throw new Error("Invalid Xvfb display number");
    const display = ":" + Number(line.trim());
    checkDisplay(display);
    return display;
  }
  throw new Error("Xvfb exited before reporting its display");
}

export async function withPrivateDisplay(work, xvfb, env, signal, use) {
  signal.throwIfAborted();
  const ready = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  const child = NodeChildProcess.spawn(
    xvfb,
    [
      "-displayfd",
      "1",
      "-screen",
      "0",
      "1600x1000x24",
      "-nolisten",
      "tcp",
      "-auth",
      env.XAUTHORITY,
    ],
    {
      cwd: work,
      env,
      stdio: ["ignore", "pipe", "ignore"],
    },
  );
  const closed = new Promise((resolve) => child.once("close", resolve));
  const stop = () => child.kill("SIGTERM");
  NodeProcess.default.once("exit", stop);
  const interrupted = () => child.stdout.destroy(ready.reason);
  ready.addEventListener("abort", interrupted, { once: true });
  try {
    const display = await Promise.race([
      displayNumber(child, ready),
      NodeEvents.once(child, "error").then(([error]) => Promise.reject(error)),
    ]);
    ready.removeEventListener("abort", interrupted);
    signal.throwIfAborted();
    return await use(display);
  } finally {
    ready.removeEventListener("abort", interrupted);
    stop();
    const force = setTimeout(() => child.kill("SIGKILL"), 3000);
    try {
      await closed;
    } finally {
      clearTimeout(force);
      NodeProcess.default.off("exit", stop);
    }
  }
}

export async function withWorkspace(run, temp = NodeOS.tmpdir()) {
  const work = await NodeFSP.mkdtemp(NodePath.join(temp, "ntpo-e2e-"));
  const cleanup = () => NodeFS.rmSync(work, { recursive: true, force: true });
  NodeProcess.default.once("exit", cleanup);
  try {
    const env = isolatedEnvironment(work, NodeProcess.env.PATH ?? "/usr/bin:/bin");
    await Promise.all(
      [
        "HOME",
        "NTPO_HOME",
        "XDG_CONFIG_HOME",
        "XDG_DATA_HOME",
        "XDG_CACHE_HOME",
        "XDG_STATE_HOME",
        "XDG_RUNTIME_DIR",
        "TMPDIR",
      ].map((key) => NodeFSP.mkdir(env[key], { mode: 0o700 })),
    );
    await NodeFSP.writeFile(env.XAUTHORITY, authRecord(), { mode: 0o600 });
    return await run(work, env);
  } finally {
    await NodeFSP.rm(work, { recursive: true, force: true });
    NodeProcess.default.off("exit", cleanup);
  }
}

async function sandboxHelper(helperPath) {
  const helper = await NodeFSP.realpath(helperPath);
  const stat = await NodeFSP.stat(helper);
  await NodeFSP.access(helper, NodeFSP.constants.X_OK);
  if (!stat.isFile() || stat.uid !== 0 || !(stat.mode & 0o4000) || stat.mode & 0o022)
    throw new Error("Expected a root-owned setuid sandbox helper without group/world write access");
  return helper;
}

async function copyRuntime(work, executable, helper) {
  const runtime = NodePath.join(work, "runtime");
  await NodeFSP.cp(NodePath.dirname(executable), runtime, {
    recursive: true,
    mode: NodeFSP.constants.COPYFILE_FICLONE,
  });
  const link = NodePath.join(runtime, "chrome-sandbox");
  await NodeFSP.rm(link, { force: true });
  await NodeFSP.symlink(helper, link);
  return NodePath.join(runtime, NodePath.basename(executable));
}

function processStatus(text) {
  const field = (key) => Number(new RegExp("^" + key + ":\\s+(\\d+)", "m").exec(text)?.[1]);
  return {
    seccomp: field("Seccomp"),
    filters: field("Seccomp_filters"),
    noNewPrivs: field("NoNewPrivs"),
  };
}

export function mergeConsoleErrors(observed, cdp) {
  const unmatched = [...observed];
  const merged = [...observed];
  for (const { text, url } of cdp) {
    const index = unmatched.indexOf(text);
    if (index === -1) merged.push(url ? text + " " + url.replace(/[?#].*/u, "") : text);
    else unmatched.splice(index, 1);
  }
  return merged;
}

export function verifyProof(proof) {
  const s = proof.sandbox;
  if (
    !s ||
    s.disabled ||
    s.preference !== true ||
    s.renderer.seccomp !== 2 ||
    s.renderer.noNewPrivs !== 1 ||
    !(s.renderer.filters > s.browser.filters)
  )
    throw new Error("Renderer OS sandbox proof failed");
  if (proof.consoleErrors.length || proof.pageErrors.length)
    throw new Error("Unexpected renderer console or page errors");
}

function verifyIsolation(proof) {
  const data = proof.dataDirectories;
  const failures = [
    !/^ntpo:\/\/app\//.test(proof.pageUrl ?? "") && "page origin is not ntpo://app",
    proof.foreignSchemeRequests.length > 0 && "a t3code:// request was made",
    proof.telemetryPrompt && "a usage data prompt is visible",
    (!data || data.homeNtpo === null) && "no data under HOME/.ntpo",
    data?.homeT3 !== null && "HOME/.t3 exists",
    (data?.ntpoHomeVariable?.length ?? 0) > 0 && "NTPO_HOME received data",
  ].filter(Boolean);
  if (failures.length) throw new Error("Isolation proof failed: " + failures.join("; "));
}

async function readDiagnostics(work, proof) {
  const errors = await NodeFSP.readFile(
    NodePath.join(work, "run", "renderer-errors.jsonl"),
    "utf8",
  );
  for (const line of errors.split("\n").filter(Boolean)) {
    const { kind, message } = JSON.parse(line);
    if (kind === "navigation") {
      if (message.startsWith("ntpo://app/")) proof.appNavigations.push(message);
    } else (kind === "console" ? proof.consoleErrors : proof.pageErrors).push(message);
  }
  const network = JSON.parse(await NodeFSP.readFile(NodePath.join(work, "network.json"), "utf8"));
  const start = network.constants.logEventTypes.URL_REQUEST_START_JOB;
  if (typeof start !== "number") throw new Error("Chromium network diagnostics unavailable");
  for (const event of network.events) {
    if (event.type !== start || !event.params?.url) continue;
    const url = new URL(event.params.url);
    if (/^(t3code|t3code-dev):$/.test(url.protocol))
      proof.foreignSchemeRequests.push(url.protocol + "//" + url.host + url.pathname);
    if (
      /^(https?|wss?):$/.test(url.protocol) &&
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    )
      proof.externalRequests.push({
        method: event.params.method,
        origin: url.origin,
        pathname: url.pathname,
      });
  }
}

async function workspaceWindow(app, signal) {
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(90000)]);
  while (true) {
    timeout.throwIfAborted();
    const page = app
      .windows()
      .find((candidate) => /^ntpo:\/\/app\/(?:[?#]|$)/.test(candidate.url()));
    if (
      page &&
      (await page
        .locator("body")
        .innerText({ timeout: 3000 })
        .then((text) => text.trim().length > 0))
    )
      return page;
    await NodeTimersPromises.setTimeout(150, undefined, { signal: timeout });
  }
}

async function capture(app, output, proof, signal, work) {
  app.context().on("weberror", (event) => proof.pageErrors.push(event.error().message));
  const page = await workspaceWindow(app, signal);
  proof.pageUrl = page.url();
  proof.windowUrls = app.windows().map((candidate) => candidate.url());
  const window = await app.browserWindow(page);
  const state = await app.evaluate(
    ({ app }, window) => ({
      title: window.getTitle(),
      appName: app.getName(),
      userData: app.getPath("userData"),
      disabled: app.commandLine.hasSwitch("no-sandbox") || process.argv.includes("--no-sandbox"),
      preference: window.webContents.getLastWebPreferences()?.sandbox,
      rendererPid: window.webContents.getOSProcessId(),
      browserPid: process.pid,
    }),
    window,
  );
  const rendererPolicy = await page.evaluate(async () => ({
    csp: (await fetch(location.href.split("#")[0])).headers.get("content-security-policy"),
    clerk: "__clerk_internal_electron" in window,
    clerkPasskeys: "__clerk_internal_electron_passkeys" in window,
    platform: window.desktopBridge?.getClientPlatform?.(),
  }));
  proof.rendererPolicy = rendererPolicy;
  const directives = rendererPolicy.csp?.split("; ") ?? [];
  if (
    rendererPolicy.clerk ||
    rendererPolicy.clerkPasskeys ||
    rendererPolicy.platform !== "linux" ||
    !directives.includes("script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'") ||
    !directives.includes("object-src 'self' blob:") ||
    !directives.includes(
      "frame-src 'self' blob: https://www.youtube-nocookie.com/embed/ https://player.vimeo.com/video/ https://www.loom.com/embed/",
    )
  ) {
    throw new Error("Unexpected desktop renderer policy");
  }
  const { disabled, preference, rendererPid, browserPid, ...identity } = state;
  Object.assign(proof, identity);
  const read = async (pid) => processStatus(await NodeFSP.readFile(`/proc/${pid}/status`, "utf8"));
  proof.sandbox = {
    disabled,
    preference,
    rendererPid,
    browserPid,
    renderer: await read(rendererPid),
    browser: await read(browserPid),
  };
  if (!(await NodeFSP.realpath(proof.userData)).startsWith(work + NodePath.sep))
    throw new Error("userData escaped isolated workspace");
  await page.screenshot({ path: NodePath.join(output, "01-first-screen.png") });
  const close = page.getByRole("button", { name: WIZARD_CLOSE_NAME }).first();
  if (await close.isVisible()) await close.click({ timeout: 5000 });
  await page.screenshot({ path: NodePath.join(output, "02-workspace.png") });
  const text = await page.locator("body").innerText();
  proof.telemetryPrompt = /Share usage data|collects product usage|usage data with/i.test(text);
  const idle = Number(NodeProcess.env.NTPO_E2E_IDLE_SECONDS ?? "60");
  await NodeTimersPromises.setTimeout(idle * 1000, undefined, { signal });
  proof.idleSeconds = idle;
  await page.screenshot({ path: NodePath.join(output, "03-after-idle.png") });
  proof.navigation = await app.evaluate(async (_electron, window) => {
    const contents = window.webContents;
    const before = contents.getURL();
    const observed = new Promise((resolve) =>
      contents.once("will-navigate", (event) => resolve(event.defaultPrevented)),
    );
    await contents.executeJavaScript("location.assign('ntpo://other/')");
    const prevented = await observed;
    return { before, after: contents.getURL(), prevented };
  }, window);
  if (
    !proof.navigation.prevented ||
    proof.navigation.before !== proof.navigation.after ||
    !proof.navigation.after.startsWith("ntpo://app/")
  )
    throw new Error("Desktop navigation guard failed");
}

async function listing(directory) {
  try {
    return (await NodeFSP.readdir(directory)).sort();
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function dataDirectories(env) {
  return {
    homeNtpo: await listing(NodePath.join(env.HOME, ".ntpo")),
    homeT3: await listing(NodePath.join(env.HOME, ".t3")),
    ntpoHomeVariable: await listing(env.NTPO_HOME),
    home: await listing(env.HOME),
  };
}

async function sampleSockets(rootPid, sockets, signal) {
  const run = (command, args) =>
    new Promise((resolve) =>
      NodeChildProcess.execFile(command, args, (error, stdout) => resolve(error ? "" : stdout)),
    );
  while (!signal.aborted) {
    const table = (await run("ps", ["-eo", "pid=,ppid="]))
      .trim()
      .split("\n")
      .map((line) => line.trim().split(/\s+/).map(Number));
    const tree = new Set([rootPid]);
    for (let grew = true; grew;) {
      grew = false;
      for (const [pid, ppid] of table)
        if (tree.has(ppid) && !tree.has(pid)) {
          tree.add(pid);
          grew = true;
        }
    }
    for (const line of (await run("ss", ["-H", "-tunap"])).split("\n")) {
      const pids = [...line.matchAll(/pid=(\d+)/g)].map((match) => Number(match[1]));
      if (!pids.some((pid) => tree.has(pid))) continue;
      const peer = line.trim().split(/\s+/)[5];
      if (!peer || /^(\*|0\.0\.0\.0|\[::\]|::)/.test(peer)) continue;
      if (/^(127\.|\[::1\]|\[::ffff:127\.)/.test(peer)) continue;
      const owner = pids.find((pid) => tree.has(pid));
      const command = await NodeFSP.readFile(`/proc/${owner}/cmdline`, "utf8").catch(() => "");
      sockets.add(peer + " " + command.split("\0").slice(0, 3).join(" ").slice(0, 160));
    }
    await NodeTimersPromises.setTimeout(200).catch(() => undefined);
  }
}

async function nodeConnections(file) {
  let text = "";
  try {
    text = await NodeFSP.readFile(file, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const loopback = /^(localhost|127\.|::1$|\[::1\]|0\.0\.0\.0)/;
  const records = text
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  return {
    processes: new Set(records.map((record) => record.pid)).size,
    external: records
      .filter((record) => record.kind !== "start" && record.host && !loopback.test(record.host))
      .map((record) => ({ kind: record.kind, host: record.host, port: record.port ?? null })),
  };
}

async function closeApplication(app) {
  const child = app.process();
  const force = setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null && child.pid) {
      try {
        NodeProcess.kill(-child.pid, "SIGKILL");
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
      }
    }
  }, 10000);
  try {
    await app.close();
  } finally {
    clearTimeout(force);
  }
}

export async function run(config, signal) {
  checkDisplay(NodeProcess.env.DISPLAY);
  if (NodeProcess.platform !== "linux") throw new Error("Linux is required");
  const repo = NodePath.resolve(import.meta.dirname, "..");
  const require = NodeModule.createRequire(NodePath.join(repo, "apps/desktop/package.json"));
  const entry = NodePath.join(repo, "apps/desktop/dist-electron/boot.cjs");
  const helper = await sandboxHelper(config.helper);
  await NodeFSP.access(entry);
  await NodeFSP.access(config.xvfb, NodeFSP.constants.X_OK);
  await NodeFSP.mkdir(config.output, { mode: 0o700 });
  const proof = {
    helper,
    consoleErrors: [],
    pageErrors: [],
    externalRequests: [],
    foreignSchemeRequests: [],
    appNavigations: [],
    sandbox: null,
  };
  try {
    await withWorkspace(async (work, env) => {
      const executablePath = await copyRuntime(work, require("electron"), helper);
      proof.executablePath = executablePath;
      await withPrivateDisplay(work, config.xvfb, env, signal, async (display) => {
        proof.display = display;
        const netlog = NodePath.join(work, "node-net.jsonl");
        const launchEnv = {
          ...env,
          DISPLAY: display,
          NTPO_NETLOG_FILE: netlog,
          NODE_OPTIONS:
            "--require " + NodePath.join(import.meta.dirname, "ntpo-headless-netlog.cjs"),
        };
        delete launchEnv.NTPO_HOME;
        const app = await require("playwright-core")._electron.launch({
          executablePath,
          args: [
            "--log-net-log=" + NodePath.join(work, "network.json"),
            "-r",
            NodePath.join(import.meta.dirname, "ntpo-headless-observer.cjs"),
            entry,
          ],
          cwd: work,
          env: launchEnv,
          chromiumSandbox: true,
          timeout: 90000,
        });
        const cdpConsole = [];
        app.context().on("console", (message) => {
          if (message.type() === "error")
            cdpConsole.push({ text: message.text(), url: message.location()?.url ?? "" });
        });
        const sockets = new Set();
        const sampling = new AbortController();
        const sampler = sampleSockets(app.process().pid, sockets, sampling.signal);
        try {
          await capture(app, config.output, proof, signal, work);
          proof.dataDirectories = await dataDirectories(env);
        } finally {
          sampling.abort();
          await sampler;
          proof.externalSockets = [...sockets].sort();
          await closeApplication(app);
          await readDiagnostics(work, proof);
          proof.consoleErrors = mergeConsoleErrors(proof.consoleErrors, cdpConsole);
          proof.nodeNetwork = await nodeConnections(netlog);
        }
      });
    });
    signal.throwIfAborted();
    if (!proof.appNavigations.includes("ntpo://app/#/"))
      throw new Error("Root workspace route was never observed");
    verifyProof(proof);
    verifyIsolation(proof);
  } catch (error) {
    proof.failure = String(error);
    throw error;
  } finally {
    await NodeFSP.writeFile(
      NodePath.join(config.output, "proof.json"),
      JSON.stringify(
        {
          ...proof,
          consoleErrorCount: proof.consoleErrors.length,
          pageErrorCount: proof.pageErrors.length,
        },
        null,
        2,
      ),
    );
  }
}

if (
  NodeProcess.argv[1] &&
  NodeURL.pathToFileURL(NodePath.resolve(NodeProcess.argv[1])).href === import.meta.url
) {
  const controller = new AbortController();
  const stop = () => controller.abort(new Error("Interrupted"));
  for (const name of ["SIGINT", "SIGTERM", "SIGHUP"]) NodeProcess.default.once(name, stop);
  try {
    await run(settings(NodeProcess.env, NodeProcess.argv.slice(2)), controller.signal);
  } catch (error) {
    console.error(error);
    NodeProcess.default.exitCode = 1;
  } finally {
    for (const name of ["SIGINT", "SIGTERM", "SIGHUP"]) NodeProcess.default.off(name, stop);
  }
}
