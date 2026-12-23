import { expect, it } from "vite-plus/test";
import { projectFolderHints } from "./projectFolderHint";

it("names the nearest differing parent folder only for projects that share a title", () => {
  const hints = projectFolderHints([
    { id: "a", title: "server", workspaceRoot: "/home/me/work/ntpo-v2/apps/server" },
    { id: "b", title: "server", workspaceRoot: "/home/me/ntpo/apps/server" },
    { id: "c", title: "web", workspaceRoot: "/home/me/ntpo/apps/web" },
    { id: "d", title: "tool", workspaceRoot: "C:\\work\\one\\tool" },
    { id: "e", title: "tool", workspaceRoot: "D:\\tool" },
  ]);
  expect(Object.fromEntries(hints)).toEqual({ a: "ntpo-v2", b: "ntpo", d: "one", e: "D:" });
});
