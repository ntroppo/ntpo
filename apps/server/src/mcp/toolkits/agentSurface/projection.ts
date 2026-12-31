interface Selection {
  readonly fields: Map<string, Selection>;
  whole: boolean;
}

const branch = (): Selection => ({ fields: new Map(), whole: false });

const project = (value: unknown, selection: Selection): unknown => {
  if (selection.whole) return value;
  if (Array.isArray(value)) return value.map((item) => project(item, selection));
  if (value === null || typeof value !== "object") return null;
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, item]) => {
      const child = selection.fields.get(key);
      return child === undefined ? [] : [[key, project(item, child)]];
    }),
  );
};

/** Array elements share the same selection. A parent path includes its entire subtree. */
export const projectValue = (value: unknown, paths: ReadonlyArray<string>): unknown => {
  const root = branch();
  for (const path of paths) {
    let node = root;
    for (const key of path.split(".")) {
      const child = node.fields.get(key) ?? branch();
      node.fields.set(key, child);
      node = child;
    }
    node.whole = true;
  }
  return project(value, root);
};
