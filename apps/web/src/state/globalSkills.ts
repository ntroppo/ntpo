import { createGlobalSkillsEnvironmentAtoms } from "@ntpo/client-runtime/state/global-skills";

import { connectionAtomRuntime } from "../connection/runtime";

export const globalSkillsEnvironment = createGlobalSkillsEnvironmentAtoms(connectionAtomRuntime);
