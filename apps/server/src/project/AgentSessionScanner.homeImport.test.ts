import * as NodeOS from "node:os";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";

import {
  makeTempDir,
  runRecentThreadOutcomes,
  runScan,
  writeTranscript,
} from "./AgentSessionScanner.testkit.ts";

const claudeSessionLine = (cwd: string, text: string) =>
  `${JSON.stringify({ type: "user", cwd, sessionId: "s-home-1", message: { role: "user", content: text } })}\n${JSON.stringify({ type: "assistant", message: { role: "assistant", content: "ok" } })}\n`;

it.layer(NodeServices.layer)("AgentSessionScanner explicit home directory import", (it) => {
  it.effect("keeps home excluded from auto scan but imports it when explicitly requested", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const claudeHomePath = yield* makeTempDir("ntpo-claude-home-");
      const codexHomePath = yield* makeTempDir("ntpo-codex-home-");
      const home = NodeOS.homedir();
      yield* writeTranscript({
        filePath: path.join(claudeHomePath, "projects", "-home-explicit", "session.jsonl"),
        contents: claudeSessionLine(home, "Home session prompt"),
        mtimeMs: Date.parse("2026-12-30T12:00:00.000Z"),
      });

      const scan = yield* runScan({ claudeHomePath, codexHomePath });
      expect(scan.candidates.map((candidate) => candidate.path)).not.toContain(home);

      const outcomes = yield* runRecentThreadOutcomes({
        claudeHomePath,
        codexHomePath,
        workspaceRoot: home,
      });

      expect(outcomes).toHaveLength(1);
      expect(outcomes[0]).toMatchObject({
        _tag: "Importable",
        thread: {
          messages: [
            { role: "user", text: "Home session prompt" },
            { role: "assistant", text: "ok" },
          ],
        },
      });
    }),
  );
});
