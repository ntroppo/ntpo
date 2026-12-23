const fs = require("node:fs");
const net = require("node:net");
const dns = require("node:dns");
const file = process.env.NTPO_NETLOG_FILE;
const rec = (kind, detail) => {
  if (!file) return;
  try {
    fs.appendFileSync(
      file,
      JSON.stringify({
        t: Date.now(),
        pid: process.pid,
        argv1: process.argv[1] ?? null,
        kind,
        ...detail,
      }) + "\n",
    );
  } catch {}
};
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  let o = args[0];
  if (Array.isArray(o)) o = o[0];
  if (o && typeof o === "object")
    rec("connect", { host: o.host ?? null, port: o.port ?? null, path: o.path ?? null });
  else rec("connect", { port: o ?? null, host: typeof args[1] === "string" ? args[1] : null });
  return connect.apply(this, args);
};
const lookup = dns.lookup;
dns.lookup = function (host, ...rest) {
  rec("lookup", { host });
  return lookup.call(this, host, ...rest);
};
const plookup = dns.promises.lookup;
dns.promises.lookup = function (host, ...rest) {
  rec("lookup", { host });
  return plookup.call(this, host, ...rest);
};
rec("start", {});
