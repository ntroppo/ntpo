import { expect, it } from "@effect/vitest";
import * as BootService from "./bootService.ts";

const linuxPlan = {
  program: ["/home/sam/.t3/runtime/ntpo/versions/1.2.3/ntpo", "__service-launcher"],
  baseDir: "/home/sam/.t3",
  logPath: "/home/sam/.t3/userdata/logs/boot-service.log",
  unitPath: "/home/sam/.config/systemd/user/ntpo.service",
};

it("reads the served T3 home back out of a rendered unit or plist", () => {
  const plan = (baseDir: string) => ({
    program: [`${baseDir}/runtime/ntpo/versions/1.2.3/ntpo`, "__service-launcher"],
    baseDir,
    logPath: `${baseDir}/userdata/logs/boot-service.log`,
    unitPath: "/home/sam/.config/systemd/user/ntpo.service",
  });

  expect(
    BootService.bootServiceBaseDirOf(BootService.renderBootServiceUnit(plan("/home/sam/.t3"))),
  ).toBe("/home/sam/.t3");
  expect(
    BootService.bootServiceBaseDirOf(
      BootService.renderBootServiceUnit(plan("/home/sam/T3 Data/100%")),
    ),
  ).toBe("/home/sam/T3 Data/100%");
  expect(
    BootService.bootServiceBaseDirOf(
      BootService.renderBootServicePlist(plan("/Users/sam/a&b"), {
        homeDir: "/Users/sam",
        environmentPath: "/usr/bin",
      }),
    ),
  ).toBe("/Users/sam/a&b");
  expect(BootService.bootServiceBaseDirOf("[Service]\nExecStart=/x\n")).toBeUndefined();
});

it("reads only the NTPO home of a unit, never a T3 Code one", () => {
  expect(
    BootService.bootServiceBaseDirOf("[Service]\nEnvironment=T3CODE_HOME=/home/sam/.t3\n"),
  ).toBeUndefined();
  const unit = BootService.renderBootServiceUnit(linuxPlan);
  expect(BootService.bootServiceBaseDirOf(unit)).toBe(linuxPlan.baseDir);
  expect(unit).toContain(`Environment=NTPO_HOME=${linuxPlan.baseDir}`);
  expect(unit).not.toContain("T3CODE_HOME");
});

it.each(['/home/sam/a"b', "/home/sam/a'b", "/home/sam/a\\b", "/home/sam/a\nb"])(
  "refuses a systemd executable path that cannot be loaded: %s",
  (baseDir) => {
    expect(() =>
      BootService.renderBootServiceUnit({
        program: [`${baseDir}/runtime/ntpo/versions/1.2.3/ntpo`, "__service-launcher"],
        baseDir,
        logPath: `${baseDir}/boot-service.log`,
        unitPath: "/tmp/ntpo.service",
      }),
    ).toThrow();
  },
);

it.each([
  ["a unit", "/home/sam/T3 Data/100%$x", BootService.renderBootServiceUnit],
  [
    "a plist",
    "/Users/sam/a&b <c>",
    (plan: BootService.BootServicePlan) =>
      BootService.renderBootServicePlist(plan, { homeDir: "/Users/sam", environmentPath: "" }),
  ],
] as const)("reads the launcher back out of %s", (_, baseDir, render) => {
  const program = `${baseDir}/runtime/versions/1.2.3/t3`;
  expect(
    BootService.bootServiceProgramOf(
      render({ program: [program, "__service-launcher"], baseDir, logPath: "/log", unitPath: "" }),
    ),
  ).toBe(program);
});
