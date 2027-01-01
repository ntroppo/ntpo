import { useAtomValue } from "@effect/atom-react";
import { PROVIDER_DISPLAY_NAMES, type EnvironmentId, type ServerProvider } from "@ntpo/contracts";
import { useGT } from "gt-react";
import { useState } from "react";

import { serverEnvironment } from "../../state/server";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { Button } from "../ui/button";
import { providerClients } from "./providerDriverMeta";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { agentOwnSkills, matchesSkillSearch } from "./skillsSettings.logic";

const SHORT_LIST = 6;
const NO_PROVIDERS: ReadonlyArray<ServerProvider> = [];

export function AgentOwnSkills({
  environmentId,
  query,
}: {
  readonly environmentId: EnvironmentId;
  readonly query: string;
}) {
  const gt = useGT();
  const providers = useAtomValue(
    serverEnvironment.configValueAtom(environmentId),
    (config) => config?.providers ?? NO_PROVIDERS,
  );
  const [all, setAll] = useState(false);
  const skills = agentOwnSkills(
    providers,
    (driver) => providerClients.get(driver)?.executionLocation !== "cloud",
  ).filter(({ skill }) =>
    matchesSkillSearch(
      query,
      skill.name,
      skill.displayName,
      skill.shortDescription,
      skill.description,
    ),
  );
  if (skills.length === 0) return null;
  const shown =
    all || query.trim() !== "" || skills.length <= SHORT_LIST + 1
      ? skills
      : skills.slice(0, SHORT_LIST);
  return (
    <SettingsSection id="agent-skills" title={gt("Skills by agent")}>
      {shown.map(({ skill, drivers }) => (
        <SettingsRow
          key={skill.path}
          title={skill.displayName ?? skill.name}
          description={
            <span className="line-clamp-2">{skill.shortDescription ?? skill.description}</span>
          }
          control={
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              {skill.enabled ? null : <span>{gt("Off")} ·</span>}
              {drivers.map((driver) => {
                const name = PROVIDER_DISPLAY_NAMES[driver] ?? driver;
                return (
                  <span key={driver} className="flex items-center gap-2">
                    {name}
                    <ProviderInstanceIcon driverKind={driver} displayName={name} size="compact" />
                  </span>
                );
              })}
            </div>
          }
        />
      ))}
      {shown.length < skills.length ? (
        <div className="flex justify-center py-1.5">
          <Button size="sm" variant="ghost-muted" onClick={() => setAll(true)}>
            {gt("Show all {count}", { count: skills.length })}
          </Button>
        </div>
      ) : null}
    </SettingsSection>
  );
}
