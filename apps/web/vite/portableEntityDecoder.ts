const PACKAGE = "decode-named-character-reference";
const DOM_ENTRY = /index\.dom\.js$/u;

interface ResolvedId {
  readonly id: string;
}

interface ResolveContext {
  resolve(
    source: string,
    importer: string | undefined,
    options: { readonly skipSelf: boolean },
  ): Promise<ResolvedId | null>;
}

export function portableEntityDecoderPlugin() {
  return {
    name: "ntpo:portable-entity-decoder",
    enforce: "pre" as const,
    async resolveId(this: ResolveContext, source: string, importer: string | undefined) {
      if (source !== PACKAGE) return null;
      const resolved = await this.resolve(source, importer, { skipSelf: true });
      if (resolved === null || !DOM_ENTRY.test(resolved.id)) return resolved;
      return { ...resolved, id: resolved.id.replace(DOM_ENTRY, "index.js") };
    },
  };
}
