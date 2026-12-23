import { useAtomValue } from "@effect/atom-react";
import {
  AuthProvidersManageScope,
  type EnvironmentId,
  type ProviderDriverKind,
  type ProviderInstanceId,
} from "@ntpo/contracts";
import { useState } from "react";
import { usePersistEnvironmentProviderInstanceMutation } from "~/hooks/useSettings";
import { useResearchLocale } from "~/research/i18n";
import { serverEnvironment } from "~/state/server";
import { useEnvironmentScope, readEnvironmentScope } from "~/state/session";
import { Button } from "../ui/button";
import { WizardHeader, WizardPanel } from "./OnboardingWizard";

export function EnableFirstAi({
  environmentId,
  instanceId,
  driver,
  name,
  back,
  refresh,
}: {
  environmentId: EnvironmentId;
  instanceId: ProviderInstanceId;
  driver: ProviderDriverKind;
  name: string;
  back: () => void;
  refresh: () => Promise<unknown>;
}) {
  const ko = useResearchLocale() === "ko";
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const canManage = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const persist = usePersistEnvironmentProviderInstanceMutation(environmentId);
  const [phase, setPhase] = useState<"idle" | "saving" | "refresh" | "error">("idle");
  const previous = config?.settings.providerInstances[instanceId];
  const allowed = canManage && (!previous || previous.driver === driver);
  async function enable() {
    if (
      !allowed ||
      !config ||
      phase === "saving" ||
      !readEnvironmentScope(environmentId, AuthProvidersManageScope)
    )
      return;
    setPhase("saving");
    const old = previous?.config;
    const result = await persist({
      operation: "upsert",
      instanceId,
      expectedInstance: previous ?? null,
      instance: {
        ...previous,
        driver,
        enabled: true,
        config: { ...(old && typeof old === "object" ? old : {}), enabled: true },
      },
    });
    if (result._tag === "Failure") {
      setPhase("error");
      return;
    }
    setPhase("refresh");
    await refresh();
  }
  return (
    <>
      <WizardHeader title={ko ? name + " 사용 설정" : "Enable " + name} />
      <WizardPanel>
        <p className="text-reading">
          {allowed
            ? ko
              ? "이 PC에서 이 AI를 사용할까요?"
              : "Use this AI on this computer?"
            : ko
              ? "이 계정에서는 이 AI 설정을 변경할 수 없어요."
              : "This account cannot change this provider."}
        </p>
        {phase === "error" ? (
          <p role="alert">
            {ko
              ? "설정을 저장하지 못했어요. 다시 시도해 주세요."
              : "Could not save. Please try again."}
          </p>
        ) : null}
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost-muted" disabled={phase === "saving"} onClick={back}>
            {ko ? "뒤로" : "Back"}
          </Button>
          {phase === "refresh" ? (
            <Button onClick={() => void refresh()}>{ko ? "다시 확인" : "Check again"}</Button>
          ) : (
            <Button
              disabled={!config || !allowed || phase === "saving"}
              onClick={() => void enable()}
            >
              {ko ? "사용하기" : "Enable"}
            </Button>
          )}
        </div>
      </WizardPanel>
    </>
  );
}
