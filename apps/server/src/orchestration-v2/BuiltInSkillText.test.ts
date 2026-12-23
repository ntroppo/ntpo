import {
  DEFAULT_SERVER_SETTINGS,
  ProjectId,
  type ServerSettings,
  ServerSettingsError,
  ThreadId,
} from "@ntpo/contracts";
import { it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { describe, expect } from "vite-plus/test";

import { planClaudeSkillDispatch } from "../provider/Drivers/ClaudeSkillDispatch.ts";
import { builtInSkillProviderText } from "./BuiltInSkillText.ts";
import { ProjectionStoreThreadNotFoundError } from "./ProjectionStore.ts";

const ordinary = ProjectId.make("ordinary");
const optedOut = ProjectId.make("opted-out");
const settings: ServerSettings = {
  ...DEFAULT_SERVER_SETTINGS,
  projectSettingsOverrides: {
    [optedOut]: { builtInSkills: { "ntpo-discipline": { enabled: false } } },
  },
};
const serving = Option.some({ getSettings: Effect.succeed(settings) });
const BLOCK = '<ntpo_skill name="ntpo-discipline">';
const blocks = (text: string) => text.split(BLOCK).length - 1;
const send = (
  text: string,
  options: {
    readonly driver?: string;
    readonly project?: ProjectId | null;
    readonly settings?: Parameters<typeof builtInSkillProviderText>[0];
  } = {},
) =>
  builtInSkillProviderText(options.settings ?? serving, {
    message: { text },
    driver: options.driver ?? "codex",
    project: Effect.succeed(options.project === undefined ? ordinary : options.project),
  });

describe("ntpo-discipline delivery to the provider", () => {
  it.effect(
    "reaches every provider that carries NTPO instructions only when the message names it",
    () =>
      Effect.gen(function* () {
        for (const driver of [
          "codex",
          "claudeAgent",
          "cursor",
          "grok",
          "antigravity",
          "opencode",
          "pi",
        ]) {
          expect(blocks(yield* send("Plan it $ntpo-discipline", { driver }))).toBe(1);
          expect(yield* send("Plan it", { driver })).toBe("Plan it");
        }
        for (const driver of ["claudeCloud"]) {
          expect(yield* send("Plan it $ntpo-discipline", { driver })).toBe(
            "Plan it $ntpo-discipline",
          );
        }
      }),
  );

  it.effect.each(["codex", "grok"])(
    "leaves a project that switched it off without the guidance (%s)",
    (driver) =>
      Effect.gen(function* () {
        expect(blocks(yield* send("Plan $ntpo-discipline", { driver, project: optedOut }))).toBe(0);
        expect(blocks(yield* send("Plan $ntpo-discipline", { driver, project: null }))).toBe(1);
        expect(
          blocks(
            yield* send("Plan $ntpo-discipline", {
              driver,
              settings: Option.some({
                getSettings: Effect.succeed({
                  ...settings,
                  disabledBuiltInSkills: ["ntpo-discipline"],
                }),
              }),
            }),
          ),
        ).toBe(0);
      }),
  );

  it.effect(
    "delivers nothing when the settings cannot be read, so an opt-out is never skipped",
    () =>
      Effect.gen(function* () {
        expect(yield* send("Plan $ntpo-discipline", { settings: Option.none() })).toBe(
          "Plan $ntpo-discipline",
        );
        const failing = Option.some({
          getSettings: Effect.fail(
            new ServerSettingsError({ settingsPath: "settings.json", operation: "read-file" }),
          ),
        });
        expect(yield* send("Plan $ntpo-discipline", { settings: failing })).toBe(
          "Plan $ntpo-discipline",
        );
        const projectUnknown = builtInSkillProviderText(serving, {
          message: { text: "Plan $ntpo-discipline" },
          driver: "codex",
          project: Effect.fail(
            new ProjectionStoreThreadNotFoundError({ threadId: ThreadId.make("thread-gone") }),
          ),
        });
        expect(yield* projectUnknown).toBe("Plan $ntpo-discipline");
      }),
  );

  it.effect("gives Claude the guidance once beside its own skills, a same-name one included", () =>
    Effect.gen(function* () {
      for (const native of ["review", "ntpo-discipline"]) {
        const text = yield* send(`$ntpo-discipline then $${native} the diff`, {
          driver: "claudeAgent",
        });
        const dispatch = planClaudeSkillDispatch(
          text,
          new Map([[native, { path: `/repo/.claude/skills/${native}/SKILL.md` }]]),
        );
        expect(dispatch?.skillName).toBe(native);
        expect(blocks(`${dispatch?.leadingText ?? ""}\n${dispatch?.commandText ?? ""}`)).toBe(1);
      }
    }),
  );

  it.effect("leaves a native command first and without the guidance", () =>
    Effect.gen(function* () {
      expect(yield* send("/review $ntpo-discipline", { driver: "claudeAgent" })).toBe(
        "/review $ntpo-discipline",
      );
    }),
  );
});

describe("ntpo-docs delivery to the provider", () => {
  it.effect("carries the docs-first workflow only on the turn that names it", () =>
    Effect.gen(function* () {
      const named = yield* send("How do I reach NTPO over Tailscale? $ntpo-docs");
      expect(named).toContain('<ntpo_skill name="ntpo-docs">');
      expect(named).toContain("docs.search");
      expect(blocks(named)).toBe(0);
      expect(yield* send("How do I reach NTPO over Tailscale?")).toBe(
        "How do I reach NTPO over Tailscale?",
      );
      const optedOut = Option.some({
        getSettings: Effect.succeed({
          ...DEFAULT_SERVER_SETTINGS,
          disabledBuiltInSkills: ["ntpo-docs"],
        }),
      });
      expect(yield* send("Explain $ntpo-docs", { settings: optedOut })).toBe("Explain $ntpo-docs");
    }),
  );
});
