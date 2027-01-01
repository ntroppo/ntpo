import { resolveProviderSkillSourceKind } from "@ntpo/client-runtime/providerSkills";
import {
  NTPO_SKILL_SCOPE,
  type ProviderDriverKind,
  type ServerProvider,
  type ServerProviderSkill,
} from "@ntpo/contracts";

/** Every word of the search appears in at least one of the texts. */
export function matchesSkillSearch(
  query: string,
  ...texts: ReadonlyArray<string | null | undefined>
): boolean {
  const haystack = texts.join("\n").normalize("NFC").toLowerCase();
  return query
    .normalize("NFC")
    .toLowerCase()
    .split(/\s+/)
    .every((word) => haystack.includes(word));
}

const NO_SKILLS: ReadonlyArray<ServerProviderSkill> = [];

export function publishedNtpoSkills(
  providers: ReadonlyArray<{ readonly skills: ReadonlyArray<ServerProviderSkill> }> | undefined,
): ReadonlyArray<ServerProviderSkill> {
  const byName = new Map<string, ServerProviderSkill>();
  for (const provider of providers ?? [])
    for (const skill of provider.skills)
      if (skill.scope === NTPO_SKILL_SCOPE && !byName.has(skill.name))
        byName.set(skill.name, skill);
  return byName.size === 0 ? NO_SKILLS : [...byName.values()];
}

export interface AgentSkill {
  readonly skill: ServerProviderSkill;
  readonly drivers: ReadonlyArray<ProviderDriverKind>;
}

/**
 * Skills agents find in their own folders. Copies of one skill, with the same name and description,
 * are one row that names every agent holding it. ntpo's skills have their own list, and a project's
 * skills belong to that project.
 */
export function agentOwnSkills(
  providers: ReadonlyArray<Pick<ServerProvider, "driver" | "enabled" | "skills">>,
  isLocalDriver: (driver: ProviderDriverKind) => boolean,
): ReadonlyArray<AgentSkill> {
  const bySkill = new Map<string, { skill: ServerProviderSkill; drivers: ProviderDriverKind[] }>();
  for (const provider of providers) {
    if (!provider.enabled || !isLocalDriver(provider.driver)) continue;
    for (const skill of provider.skills) {
      const kind = resolveProviderSkillSourceKind(skill);
      if (kind === "ntpo" || kind === "builtin" || kind === "repo" || kind === "project") continue;
      const key = JSON.stringify([skill.name, skill.description ?? ""]);
      const entry = bySkill.get(key);
      if (!entry) {
        bySkill.set(key, { skill, drivers: [provider.driver] });
        continue;
      }
      if (!entry.drivers.includes(provider.driver)) entry.drivers.push(provider.driver);
      // Off is worth saying only when no agent can use any copy.
      if (skill.enabled && !entry.skill.enabled) entry.skill = skill;
    }
  }
  // A plugin's skills are named plugin:skill. The person's own come first.
  const rank = ({ skill }: AgentSkill) => (skill.name.includes(":") ? 1 : 0);
  return [...bySkill.values()].toSorted(
    (a, b) => rank(a) - rank(b) || a.skill.name.localeCompare(b.skill.name),
  );
}
