import { DEFAULT_SERVER_SETTINGS, ServerSettings, ServerSettingsPatch } from "@ntpo/contracts";
import * as Schema from "effect/Schema";
import { expect, it } from "vite-plus/test";
import { applyServerSettingsPatch } from "./serverSettings.ts";

const decodeSettings = Schema.decodeSync(ServerSettings);
const decodePatch = Schema.decodeSync(ServerSettingsPatch);

it("defaults older settings and replaces the disabled global skills list through a patch", () => {
  expect(decodeSettings({}).disabledGlobalSkills).toEqual([]);
  const patch = decodePatch({ disabledGlobalSkills: ["ntpo:one"] });
  const next = applyServerSettingsPatch(DEFAULT_SERVER_SETTINGS, patch);
  expect(next.disabledGlobalSkills).toEqual(["ntpo:one"]);
  expect(applyServerSettingsPatch(next, { disabledGlobalSkills: [] }).disabledGlobalSkills).toEqual(
    [],
  );
});
