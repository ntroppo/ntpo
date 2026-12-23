import { describe, expect, it } from "vite-plus/test";
import { ntpoCallTarget } from "./callArguments.ts";

describe("ntpoCallTarget", () => {
  it("does not unwrap ACP envelopes on the authority path", () => {
    expect(
      ntpoCallTarget({
        server: "ntpo",
        tool: "ntpo_call",
        arguments: { path: "preview.click", args: { x: 1 } },
      }),
    ).toEqual({ path: "ntpo_call", args: { path: "preview.click", args: { x: 1 } } });
  });
});
