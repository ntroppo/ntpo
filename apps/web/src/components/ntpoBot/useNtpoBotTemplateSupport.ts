import { AuthSettingsWriteScope, type EnvironmentId } from "@ntpo/contracts";
import { useEnvironment } from "~/state/environments";
import { useEnvironmentScope } from "~/state/session";

export function useNtpoBotTemplateSupport(environmentId: EnvironmentId): boolean {
  const environment = useEnvironment(environmentId);
  const mayConfigure = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  return (
    mayConfigure && environment?.serverConfig?.environment.capabilities.ntpoBotTemplates === true
  );
}
