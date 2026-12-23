import { it, expect } from "vite-plus/test";
import { source, checkLimits, sftpArgs } from "./remoteImport.ts";
it("requires pinned SSH host verification and an SFTP subsystem without forwarding", () => {
  const args = sftpArgs("lab");
  expect(args).toContain("StrictHostKeyChecking=yes");
  expect(args).toContain("ClearAllForwardings=yes");
  expect(args.slice(-3)).toEqual(["--", "lab", "sftp"]);
  expect(args).toContain("-s");
  expect(() => sftpArgs("-oProxyCommand=bad")).toThrow();
});
it("rejects traversal, complex patterns, oversized files and bundles before staging", () => {
  const spec = { alias: "test", dir: "/home/한글 폴더", pattern: "*" };
  expect(source(spec)).toEqual(spec);
  for (const dir of ["../sample", "/home/../test", "/tmp/x\nget", "/home//data", "/"])
    expect(() => source({ ...spec, dir })).toThrow();
  expect(() => source({ ...spec, pattern: "../*" })).toThrow();
  expect(() => checkLimits("x.md", 5242881, 0)).toThrow();
  expect(() => checkLimits("x.csv", 52428801, 0)).toThrow();
  expect(() => checkLimits("x.csv", 20, 209715200)).toThrow();
});
