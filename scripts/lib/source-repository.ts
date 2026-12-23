// ntroppo/ntpo hosts both the public source and release downloads. Block stale links to
// the former download repository in packaged guides and builds.
export const LEGACY_REPOSITORY_REFERENCE = String.raw`(?:github\.com[/:]|raw\.githubusercontent\.com/|repos/)ntroppo/ntpo-releases(?=$|[^a-z0-9_])`;
