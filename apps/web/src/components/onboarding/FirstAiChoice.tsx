import { useAtomValue } from "@effect/atom-react";
import {
  AuthProvidersManageScope,
  defaultInstanceIdForDriver,
  type EnvironmentId,
  type ProviderInstanceId,
  type ServerProvider,
} from "@ntpo/contracts";
import { useEffect, useState } from "react";
import { useComposerDraftStore } from "~/composerDraftStore";
import { getDefaultProviderInstanceModel } from "~/providerInstances";
import { useResearchLocale } from "~/research/i18n";
import { useEnvironmentScope } from "~/state/session";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { getOnboardingProviderState } from "~/onboarding/providerReadiness.logic";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { providerClients } from "../settings/providerDriverMeta";
import { ProviderWizardAuthenticationStep } from "../settings/ProviderWizardAuthenticationStep";
import { ArrowLeftIcon, ChevronRightIcon } from "../solar";
import { Button } from "../ui/button";

import { WizardHeader, WizardPanel } from "./OnboardingWizard";
import { EnableFirstAi } from "./EnableFirstAi";
import { ConnectedAgentsStep } from "./WelcomeAgents";

function nameOf(provider: ServerProvider) {
  const label =
    provider.driver === "codex"
      ? "ChatGPT"
      : (providerClients.get(provider.driver)?.label ?? provider.driver);
  const custom = provider.displayName;
  return custom &&
    custom !== provider.driver &&
    custom !== label &&
    !(provider.driver === "codex" && custom === "Codex")
    ? label + " · " + custom
    : label;
}

const order = ["codex", "claudeAgent", "cursor", "grok", "opencode", "antigravity"];
export function FirstAiChoice({
  environmentId,
  label,
  finish,
  more,
}: {
  environmentId: EnvironmentId;
  label: string;
  finish: () => void;
  more: () => void;
}) {
  const ko = useResearchLocale() === "ko";
  const canManage = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const list = useAtomValue(serverEnvironment.providersValueAtom(environmentId));
  const refresh = useAtomCommand(serverEnvironment.refreshProviders, { reportFailure: false });
  const [chosen, choose] = useState<ProviderInstanceId | null>(null);
  // oxlint-disable-next-line ntpo/react-effect-budget -- read installed AI accounts once when this computer becomes available.
  useEffect(() => {
    void refresh({ environmentId, input: {} });
  }, [environmentId, refresh]);
  const providers = list ?? [];
  const choices = providers.map((p) => ({
    instanceId: p.instanceId,
    driver: p.driver,
    label: nameOf(p),
    provider: p as ServerProvider | undefined,
  }));
  for (const item of providerClients.definitions) {
    const driver = item.driverKind;
    const instanceId = defaultInstanceIdForDriver(driver);
    if (
      !order.includes(driver) ||
      choices.some((c) => c.driver === driver || c.instanceId === instanceId)
    )
      continue;
    choices.push({
      instanceId,
      driver,
      label: driver === "codex" ? "ChatGPT" : item.label,
      provider: undefined,
    });
  }
  const rank = (driver: string) =>
    order.indexOf(driver) < 0 ? order.length : order.indexOf(driver);
  choices.sort((a, b) => rank(a.driver) - rank(b.driver));
  const choice = choices.find((c) => c.instanceId === chosen);
  const selected = choice?.provider;
  if (choice && (!selected || !selected.enabled || selected.status === "disabled")) {
    return (
      <EnableFirstAi
        driver={choice.driver}
        environmentId={environmentId}
        instanceId={choice.instanceId}
        name={choice.label}
        back={() => choose(null)}
        refresh={() => refresh({ environmentId, input: {} })}
      />
    );
  }
  function start(provider: ServerProvider) {
    const model = getDefaultProviderInstanceModel(providers, provider.instanceId);
    if (model)
      useComposerDraftStore
        .getState()
        .setStickyModelSelection({ instanceId: provider.instanceId, model });
    finish();
  }
  if (selected) {
    const ready = getOnboardingProviderState(selected) === "ready";
    const native = selected.driver === "codex" || selected.driver === "claudeAgent";
    return (
      <>
        <WizardHeader title={nameOf(selected)} />
        <div className="px-4 pb-3">
          <Button size="sm" variant="ghost-muted" onClick={() => choose(null)}>
            <ArrowLeftIcon className="size-4" />
            {ko ? "다른 AI 선택" : "Choose another AI"}
          </Button>
        </div>
        {!canManage && selected.driver !== "claudeAgent" ? (
          <WizardPanel>
            <p className="text-reading">
              {ko
                ? "이 계정에서는 이 AI 설정을 변경할 수 없어요."
                : "This account cannot change this provider."}
            </p>
            <div className="mt-4 flex justify-end">
              <Button variant="ghost-muted" onClick={finish}>
                {ko ? "나중에 설정" : "Set up later"}
              </Button>
            </div>
          </WizardPanel>
        ) : native ? (
          <WizardPanel>
            <ConnectedAgentsStep
              environmentId={environmentId}
              machineLabel={label}
              onlyInstance={selected.instanceId}
            />
            <div className="mt-4 flex justify-end">
              <Button
                variant={ready ? "default" : "ghost-muted"}
                onClick={() => (ready ? start(selected) : finish())}
              >
                {ready ? (ko ? "시작하기" : "Start") : ko ? "나중에 설정" : "Set up later"}
              </Button>
            </div>
          </WizardPanel>
        ) : (
          <ProviderWizardAuthenticationStep
            key={selected.instanceId}
            environmentId={environmentId}
            environmentLabel={label}
            provider={selected}
            instanceId={selected.instanceId}
            onFinish={({ signedIn }) => (signedIn ? start(selected) : finish())}
          />
        )}
      </>
    );
  }
  return (
    <>
      <WizardHeader title={ko ? "어떤 AI를 사용할까요?" : "Which AI would you like to use?"} />
      <WizardPanel className="border-0 pt-0">
        <div className="mb-4 flex items-center gap-2 text-detail text-muted-foreground">
          <span className="size-1.5 shrink-0 rounded-full bg-success-foreground" />
          <span className="truncate">{label}</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {choices.map(({ instanceId, driver, label: aiLabel, provider: p }) => {
            const ready = getOnboardingProviderState(p) === "ready";
            return (
              <Button
                key={instanceId}
                variant="outline"
                className="h-auto min-h-13 min-w-0 justify-start"
                aria-label={aiLabel}
                onClick={() => (ready && p ? start(p) : choose(instanceId))}
              >
                <ProviderInstanceIcon
                  driverKind={driver}
                  displayName={aiLabel}
                  iconClassName="size-5"
                />
                <span className="flex-1 truncate text-left">{aiLabel}</span>
                {ready ? (
                  <span className="text-meta text-success-foreground">
                    {ko ? "연결됨" : "Ready"}
                  </span>
                ) : null}
                <ChevronRightIcon className="size-4 text-muted-foreground" />
              </Button>
            );
          })}
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-between">
          <Button variant="ghost-muted" size="sm" onClick={more}>
            {ko ? "다른 컴퓨터 설정" : "Set up other computers"}
          </Button>
          <Button variant="ghost" size="sm" onClick={finish}>
            {ko ? "나중에 설정" : "Set up later"}
          </Button>
        </div>
      </WizardPanel>
    </>
  );
}
