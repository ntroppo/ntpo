import { DEFAULT_SERVER_SETTINGS, type ProjectId } from "@ntpo/contracts";
import { applyServerSettingsPatch } from "@ntpo/shared/serverSettings";
import { describe, expect, it } from "vite-plus/test";

import { builtInSkillEnvironmentPatch, builtInSkillProjectPatch } from "./builtInSkillSettings.ts";

const first = "first" as ProjectId;
const second = "second" as ProjectId;

describe("built-in skill settings patches", () => {
  it("opts one project out then inherits again without changing the other project", () => {
    const settings = {
      ...DEFAULT_SERVER_SETTINGS,
      projectSettingsOverrides: {
        [second]: { builtInSkills: { "ntpo-discipline": { enabled: false } } },
      },
    };
    const off = builtInSkillProjectPatch(settings, [first], "ntpo-discipline", false);
    expect(off).toEqual({ [first]: { builtInSkills: { "ntpo-discipline": { enabled: false } } } });
    const optedOut = applyServerSettingsPatch(settings, { projectSettingsOverrides: off });
    const inherit = builtInSkillProjectPatch(optedOut, [first], "ntpo-discipline", undefined);
    expect(inherit).toEqual({ [first]: { builtInSkills: {} } });
    const inherited = applyServerSettingsPatch(optedOut, { projectSettingsOverrides: inherit });
    expect(inherited.projectSettingsOverrides[first]).toBeUndefined();
    expect(inherited.projectSettingsOverrides[second]).toEqual(
      settings.projectSettingsOverrides[second],
    );
  });

  it("keeps sibling settings and other skill names on both explicit and inherited writes", () => {
    const settings = {
      projectSettingsOverrides: {
        [first]: {
          defaultAutoPull: true,
          builtInSkills: { other: { enabled: false }, "ntpo-discipline": { enabled: false } },
        },
      },
    };
    expect(builtInSkillProjectPatch(settings, [first], "ntpo-discipline", true)).toEqual({
      [first]: {
        defaultAutoPull: true,
        builtInSkills: { other: { enabled: false }, "ntpo-discipline": { enabled: true } },
      },
    });
    expect(builtInSkillProjectPatch(settings, [first], "ntpo-discipline", undefined)).toEqual({
      [first]: { defaultAutoPull: true, builtInSkills: { other: { enabled: false } } },
    });
    expect(
      builtInSkillProjectPatch(
        { projectSettingsOverrides: {} },
        [first],
        "ntpo-discipline",
        undefined,
      ),
    ).toEqual({ [first]: { builtInSkills: {} } });
    expect(settings.projectSettingsOverrides[first]?.builtInSkills["ntpo-discipline"].enabled).toBe(
      false,
    );
  });

  it("keeps newer names when enabling and disabling an environment skill", () => {
    const off = builtInSkillEnvironmentPatch(
      ["skill-from-a-newer-build"],
      "ntpo-discipline",
      false,
    );
    expect(off.disabledBuiltInSkills).toEqual(["skill-from-a-newer-build", "ntpo-discipline"]);
    expect(
      builtInSkillEnvironmentPatch(off.disabledBuiltInSkills, "ntpo-discipline", true),
    ).toEqual({ disabledBuiltInSkills: ["skill-from-a-newer-build"] });
  });
});
