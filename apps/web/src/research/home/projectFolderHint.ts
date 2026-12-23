/**
 * For projects that share a title, the first parent folder (nearest first) whose
 * name differs between them, so same-named rows can be told apart.
 */
export function projectFolderHints(
  projects: readonly {
    readonly id: string;
    readonly title: string;
    readonly workspaceRoot: string;
  }[],
): Map<string, string> {
  const hints = new Map<string, string>();
  const groups = new Map<string, (typeof projects)[number][]>();
  for (const project of projects) {
    groups.set(project.title, [...(groups.get(project.title) ?? []), project]);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const parents = group.map((project) =>
      project.workspaceRoot
        .split(/[\\/]+/u)
        .filter(Boolean)
        .slice(0, -1)
        .toReversed(),
    );
    const depth = Math.max(...parents.map((segments) => segments.length));
    for (let index = 0; index < depth; index++) {
      const names = parents.map((segments) => segments[index] ?? "/");
      if (new Set(names).size === 1) continue;
      group.forEach((project, at) => hints.set(project.id, names[at] ?? "/"));
      break;
    }
  }
  return hints;
}
