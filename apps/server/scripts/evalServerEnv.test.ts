import { expect, it } from "@effect/vitest";
import { evalServerEnv } from "./evalServerEnv.ts";

it("starts eval fixtures on their own home even when NTPO_HOME points at a real install", () => {
  const env = evalServerEnv({ NTPO_HOME: "/Users/someone/.ntpo", PATH: "/bin" }, "/tmp/eval/ntpo");
  expect(env.NTPO_HOME).toBe("/tmp/eval/ntpo");
  expect(env.PATH).toBe("/bin");
});
