import * as NodeServices from "@effect/platform-node/NodeServices";
import { it } from "@effect/vitest";
import { DEFAULT_SERVER_SETTINGS, ProjectId, ThreadId, type ServerSettings } from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import { expect } from "vite-plus/test";

import { providerTextWithSkills } from "./NtpoSkillText.ts";

it.effect("identifies the agent who sent a provider prompt while preserving commands", () =>
  Effect.gen(function* () {
    const send = (text: string) =>
      providerTextWithSkills(Option.none(), {
        message: {
          text,
          createdBy: "agent",
          creationSource: "mcp",
          senderThreadId: ThreadId.make("source"),
        },
        driver: "codex",
        project: Effect.succeed(null),
      });
    expect(yield* send("Review this")).toContain('agent in NTPO thread "source"');
    expect(yield* send("/compact")).toBe("/compact");
  }),
);

it.effect("delivers an enabled NTPO skill to eligible drivers, read at send time", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-turn-skills-" });
    const dir = path.join(root, "one");
    yield* fs.makeDirectory(dir);
    yield* fs.writeFileString(path.join(dir, "SKILL.md"), "first instructions");
    const send = (
      text: string,
      current: ServerSettings = DEFAULT_SERVER_SETTINGS,
      driver = "codex",
    ) =>
      providerTextWithSkills(Option.some({ getSettings: Effect.succeed(current) }), {
        message: { text },
        driver,
        globalSkillsDir: root,
        project: Effect.succeed(ProjectId.make("project")),
      });
    expect(yield* send("do $ntpo:one")).toContain('name="ntpo:one"');
    yield* fs.writeFileString(path.join(dir, "SKILL.md"), "updated instructions");
    expect(yield* send("do $ntpo:one")).toContain("updated instructions");
    expect(
      yield* send("do $ntpo:one", {
        ...DEFAULT_SERVER_SETTINGS,
        disabledGlobalSkills: ["ntpo:one"],
      }),
    ).toBe("do $ntpo:one");
    expect(yield* send("do $ntpo:one", DEFAULT_SERVER_SETTINGS, "claudeCloud")).toBe(
      "do $ntpo:one",
    );
    expect(yield* send("/native $ntpo:one")).toBe("/native $ntpo:one");
  }).pipe(Effect.provide(NodeServices.layer), Effect.scoped),
);
