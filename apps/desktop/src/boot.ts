require("./compileCache.cjs");
// The original desktop shell owns all ordinary launches, including deep links.
const normalLaunch = (argv: readonly string[]) =>
  !argv.includes("--ntpo-offline") ||
  argv.some(
    (arg) =>
      arg === "--ntpo-chat" ||
      arg === "--version" ||
      arg === "--help" ||
      arg.startsWith("--headless") ||
      /^ntpo(?:-dev)?:\/\//u.test(arg),
  );
const normal = normalLaunch(process.argv);
if (!normal) require("electron").app.commandLine.appendSwitch("disable-background-networking");
Object.assign(globalThis, {
  ntpoBoot: { normal, normalLaunch },
});
require("./main.cjs");
