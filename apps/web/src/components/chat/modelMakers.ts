/** Well-known makers, in the order their groups are listed. */
const MAKERS: ReadonlyMap<string, string> = new Map([
  ["openai", "OpenAI"],
  ["anthropic", "Anthropic"],
  ["google", "Google"],
  ["x-ai", "xAI"],
  ["xai", "xAI"],
  ["meta-llama", "Meta"],
  ["deepseek", "DeepSeek"],
  ["qwen", "Qwen"],
  ["mistralai", "Mistral"],
  ["moonshotai", "Moonshot AI"],
  ["z-ai", "Z.ai"],
  ["minimax", "MiniMax"],
  ["nvidia", "NVIDIA"],
]);

const NATIVE_MAKERS: Readonly<Record<string, string>> = {
  codex: "openai",
  claudeAgent: "anthropic",
  claudeCloud: "anthropic",
};

const capitalized = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** The company behind a model: the part before its own name in the slug, or the agent's own maker. */
export function modelMaker(model: {
  readonly slug: string;
  readonly driverKind: string;
}): string | null {
  const path = model.slug.split("/");
  const owner = path.at(-2)?.replace(/^~/u, "").toLowerCase() ?? NATIVE_MAKERS[model.driverKind];
  if (!owner) return null;
  return MAKERS.get(owner) ?? owner.split("-").map(capitalized).join(" ");
}

/**
 * Groups models under their maker: the agent's own first, then well-known ones, then the rest as
 * listed. Null when there is nothing to tell apart.
 */
export function groupModelsByMaker<
  T extends { readonly slug: string; readonly driverKind: string },
>(
  models: ReadonlyArray<T>,
): ReadonlyArray<{ readonly maker: string; readonly models: T[] }> | null {
  const groups = new Map<string, T[]>();
  for (const model of models) {
    const maker = modelMaker(model);
    if (maker === null) return null;
    const group = groups.get(maker);
    if (group) group.push(model);
    else groups.set(maker, [model]);
  }
  if (groups.size < 2) return null;
  const known = [...new Set(MAKERS.values())];
  const native = MAKERS.get(NATIVE_MAKERS[models[0]?.driverKind ?? ""] ?? "");
  const rank = (maker: string) => {
    if (maker === native) return -1;
    const index = known.indexOf(maker);
    return index < 0 ? known.length : index;
  };
  return [...groups]
    .map(([maker, own]) => ({ maker, models: own }))
    .toSorted((left, right) => rank(left.maker) - rank(right.maker));
}

/** Some catalogs report a model's address as its name, such as `anthropic/claude-Opus-4-8`. */
export function readableModelName(name: string): string {
  if (/\s/u.test(name)) return name;
  const own = name.slice(name.lastIndexOf("/") + 1) || name;
  if (/^claude-/iu.test(own))
    return own
      .replace(/(?<=-\d{1,2})-(?=\d{1,2}(?:-|$))/gu, ".")
      .split("-")
      .map(capitalized)
      .join(" ");
  const gpt = /^gpt-(\d[\w.]*)-(.+)$/iu.exec(own);
  if (gpt) return `GPT-${gpt[1]} ${(gpt[2] ?? "").split("-").map(capitalized).join(" ")}`;
  return own;
}
