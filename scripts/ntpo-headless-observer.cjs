const NodeFS = require("node:fs");
const NodePath = require("node:path");
const { app } = require("electron");

const log = NodePath.join(process.env.XDG_RUNTIME_DIR, "renderer-errors.jsonl");
NodeFS.writeFileSync(log, "", { flag: "wx", mode: 0o600 });
app.on("web-contents-created", (_event, contents) => {
  const record = (kind, message) =>
    NodeFS.appendFileSync(log, JSON.stringify({ kind, message }) + "\n");
  contents.on("did-navigate", (_event, url) => record("navigation", url));
  contents.on("did-navigate-in-page", (_event, url, isMainFrame) => {
    if (isMainFrame) record("navigation", url);
  });
  contents.on("console-message", (_event, details) => {
    if (details.level === "error") record("console", details.message);
  });
  contents.on("preload-error", (_event, _file, error) => record("page", error.message));
  contents.on("render-process-gone", (_event, details) => {
    if (details.reason !== "clean-exit") record("page", details.reason);
  });
});
