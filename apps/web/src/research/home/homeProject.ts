import { Atom } from "effect/reactivity";
import { scopedProjectKey, scopeProjectRef } from "@ntpo/client-runtime/environment";
import type { EnvironmentProject } from "@ntpo/client-runtime/state/models";
export const projectDraft = Atom.make<string | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("research:home-project"),
);
export const homeProjectKey = (p: EnvironmentProject) =>
  scopedProjectKey(scopeProjectRef(p.environmentId, p.id));
