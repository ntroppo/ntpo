import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { deriveNtpoBotModelState } from "@ntpo/client-runtime/ntpoBot";
import type { EnvironmentId, ServerSettingsPatch } from "@ntpo/contracts";
import { useContext, useState } from "react";

import { useEnvironmentSettings } from "~/hooks/useSettings";
import { getCustomModelOptionsByInstance } from "~/modelSelection";
import {
  applyProviderInstanceSettings,
  deriveProviderInstanceEntries,
  sortProviderInstanceEntries,
} from "~/providerInstances";
import { useEnvironmentProviders } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

export function useNtpoBotModel(environmentId: EnvironmentId) {
  const registry = useContext(RegistryContext);
  const settings = useEnvironmentSettings(environmentId);
  const providers = useEnvironmentProviders().get(environmentId) ?? [];
  const canUpdate = useAtomValue(serverEnvironment.updateSettings.permissionAtom(environmentId));
  const update = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const entries = sortProviderInstanceEntries(
    applyProviderInstanceSettings(deriveProviderInstanceEntries(providers), settings, null),
  );
  const state = deriveNtpoBotModelState({ settings, entries });
  const options = getCustomModelOptionsByInstance(
    settings,
    providers,
    state.selection.instanceId,
    state.selection.model,
  );
  function save(patch: ServerSettingsPatch): Promise<boolean> {
    if (!registry.get(serverEnvironment.updateSettings.permissionAtom(environmentId)) || busy)
      return Promise.resolve(false);
    setBusy(true);
    setMessage(null);
    return update({ environmentId, input: { patch } })
      .then((result) => {
        const saved =
          result._tag === "Success" &&
          (patch.ntpoBotAlerts === undefined ||
            (result.value.ntpoBotAlerts === patch.ntpoBotAlerts &&
              !!result.value.ntpoBotResultsOnly === !!patch.ntpoBotResultsOnly));
        setMessage(saved ? null : "Could not update ntpo bot settings.");
        return saved;
      })
      .finally(() => setBusy(false));
  }
  return { ...state, settings, entries, options, allowed: canUpdate && !busy, message, save };
}
