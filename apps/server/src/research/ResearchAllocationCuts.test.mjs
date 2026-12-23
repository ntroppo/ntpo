import * as NodeFS from "node:fs";
import * as NodeChildProcess from "node:child_process";
import * as NodeAssert from "node:assert/strict";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import { guardChild } from "@ntpo/shared/errorGuards";
import { it } from "vitest";

const cuts = ["redeem", "confirm", "reserve"].flatMap((operation) =>
  ["beforeCommit", "afterCommit"].map((phase) => ({ operation, phase })),
);
it.each(cuts)(
  "reopens application accounting after process death at $operation $phase",
  async ({ operation, phase }) => {
    const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "ntpo-allocation-cut-"));
    try {
      const { signal, pid } = await new Promise((resolve, reject) => {
        const child = guardChild(
          NodeChildProcess.execFile(
            process.execPath,
            [import.meta.dirname + "/allocationCut.fixture.mjs", dir, operation, phase],
            {
              env: { HOME: dir, TMPDIR: dir, PATH: "/usr/bin:/bin" },
              cwd: dir,
              timeout: 20000,
              maxBuffer: 16384,
            },
            (error, stdout, stderr) => {
              if (error?.signal === "SIGKILL") resolve({ signal: error.signal, pid: child.pid });
              else
                reject(
                  Error(
                    "Private fixture cut missed: " + String(error?.code) + " " + stderr.slice(-500),
                  ),
                );
            },
          ),
          reject,
        );
      });
      const cut = JSON.parse(NodeFS.readFileSync(dir + "/cut.json", "utf8"));
      NodeAssert.deepEqual(cut, { operation, phase, pid, births: 0 });
      using db = new NodeSqlite.DatabaseSync(dir + "/state.sqlite", { readOnly: true });
      const count = (t) => db.prepare("SELECT count(*) AS n FROM " + t).get().n;
      const redeemed = operation !== "redeem" || phase === "afterCommit";
      const confirmed =
        operation === "reserve" || (operation === "confirm" && phase === "afterCommit");
      const reserved = operation === "reserve" && phase === "afterCommit";
      const counts = {
        accounts: count("research_job_accounts"),
        owners: count("research_allocation_owners"),
        confirmed: count("research_allocation_grants"),
        links: count("research_allocation_links"),
        holds: count("research_job_holds"),
        receipts: count("research_job_receipts"),
        outbox: count("research_job_outbox"),
      };
      NodeAssert.deepEqual(counts, {
        accounts: +redeemed,
        owners: +redeemed,
        confirmed: +confirmed,
        links: +reserved,
        holds: +reserved,
        receipts: +reserved,
        outbox: +reserved,
      });
      const hold = db
        .prepare(
          "SELECT COALESCE(SUM(amount),0) held,COALESCE(SUM(spent),0) spent FROM research_job_holds",
        )
        .get();
      NodeAssert.equal(hold.held, reserved ? 30 : 0);
      NodeAssert.equal(hold.spent, 0);
      NodeAssert.equal(
        db.prepare("SELECT COUNT(*) n FROM research_job_outbox WHERE claimed=1").get().n,
        0,
      );
      NodeAssert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
      console.log("Allocation cut", JSON.stringify({ cut, signal, counts, hold }));
    } finally {
      NodeFS.rmSync(dir, { recursive: true, force: true });
    }
  },
);
