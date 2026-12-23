import { vi } from "vite-plus/test";
export function mockBridge() {
  const save = vi.fn().mockResolvedValue(true);
  const target = vi.fn().mockResolvedValue({
    projectId: "p1",
    environmentId: "local",
    studyId: "bridge",
    runId: "r1",
    panel: "run",
  });
  vi.stubGlobal("ntpoLoops", { save, target });
  const read = async ({ projectId }: { projectId: string }) => ({
    ok: true,
    value:
      projectId !== "p1"
        ? { study: null }
        : {
            study: {
              projectId,
              studyId: "bridge",
              threadId: "last",
              status: "paused",
              hypothesis: "확인",
              baselineCommand: "PRIVATE",
            },
            questions: [],
            runs: [
              {
                runId: "r1",
                status: "failed",
                exitCode: 1,
                conditionLabel: "조건",
                stderrTail: "SECRET",
              },
            ],
          },
  });
  return { save, target, read };
}
