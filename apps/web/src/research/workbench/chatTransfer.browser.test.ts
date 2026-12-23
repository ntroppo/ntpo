import { expect, it, vi } from "vite-plus/test";
import { reportGroups, prepareChatPreview, takeChatPreview } from "./chatTransfer";
it("groups only matching turn siblings and consumes a scoped preview once without a commit", async () => {
  const groups = reportGroups([
    ...[
      "a/summary.md",
      "a/results.CSV",
      "a/img.jpg",
      "a/data.json",
      "b/image.png",
      "../other.md",
      "/abs.md",
      "a/nested/results.csv",
      "a/other.md",
    ].map((path) => ({ path, kind: "modified" })),
    { path: "a/old.csv", kind: "deleted" },
  ]);
  expect(groups).toHaveLength(2);
  expect(groups[0]).toEqual(["a/summary.md", "a/results.CSV", "a/img.jpg", "a/data.json"]);
  const call = vi
    .fn()
    .mockResolvedValueOnce({ ok: true, data: [] })
    .mockResolvedValueOnce({ ok: true, data: { id: "preview" } });
  vi.stubGlobal("reviewBridge", { call });
  try {
    const token = await prepareChatPreview(
      groups[0]!,
      "project",
      "env",
      "thread",
      async () => new ArrayBuffer(1),
    );
    expect(call.mock.calls.map(([input]) => input.method)).toEqual([
      "projects.home",
      "imports.preview",
    ]);
    expect(takeChatPreview("other")).toBeUndefined();
    expect(takeChatPreview(token)?.staged.link).toMatchObject({
      linkedProjectId: "project",
      linkedEnvironmentId: "env",
    });
    expect(takeChatPreview(token)).toBeUndefined();
  } finally {
    vi.unstubAllGlobals();
  }
});
