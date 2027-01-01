import { useGT } from "gt-react";
import { useState } from "react";

import { SearchIcon } from "~/components/solar";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { AgentOwnSkills } from "./AgentOwnSkills";
import { GlobalSkillsSettings } from "./GlobalSkillsSettings";
import { SettingsPageContainer } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";

export function SkillsSettingsPanel() {
  const gt = useGT();
  const { environment } = useSettingsScope();
  const [query, setQuery] = useState("");
  const label = gt("Search skills");
  return (
    <SettingsPageContainer>
      <InputGroup>
        <InputGroupAddon>
          <SearchIcon aria-hidden className="size-3.5" />
        </InputGroupAddon>
        <InputGroupInput
          type="text"
          role="searchbox"
          enterKeyHint="search"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || query === "") return;
            event.preventDefault();
            event.stopPropagation();
            setQuery("");
          }}
          placeholder={label}
          aria-label={label}
        />
      </InputGroup>
      {/* Each list hides itself when nothing in it matches. */}
      <div className="peer contents">
        <GlobalSkillsSettings query={query} />
        {environment ? (
          <AgentOwnSkills
            key={environment.environmentId}
            environmentId={environment.environmentId}
            query={query}
          />
        ) : null}
      </div>
      <p className="hidden px-4 text-sm text-muted-foreground peer-empty:block">
        {gt("No skills match.")}
      </p>
    </SettingsPageContainer>
  );
}
