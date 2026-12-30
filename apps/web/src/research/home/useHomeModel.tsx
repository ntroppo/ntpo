import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { useGT, useMessages } from "gt-react";
import { useRef, useState } from "react";
import {
  DEFAULT_RUNTIME_MODE,
  DEFAULT_SERVER_SETTINGS,
  type EnvironmentId,
  type ModelSelection,
  type RuntimeMode,
} from "@ntpo/contracts";
import type { EnvironmentProject } from "@ntpo/client-runtime/state/models";
import { pickModelSelection } from "@ntpo/shared/model";
import { resolveProjectSettings } from "@ntpo/shared/projectSettings";
import { ComposerControlIcon, ComposerSelectControl } from "~/components/chat/ComposerControl";
import { ProviderModelPicker } from "~/components/chat/ProviderModelPicker";
import { RuntimeModeItem } from "~/components/chat/RuntimeModeItem";
import {
  resolveCompatibleRuntimeMode,
  runtimeModeConfig,
} from "~/components/chat/runtimeModeConfig";
import { Select, SelectPopup, SelectValue } from "~/components/ui/select";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useComposerDraftStore } from "~/composerDraftStore";
import { useMergedSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import {
  getCustomModelOptionsByInstance,
  resolveEffectiveDefaultModelSelection,
  resolveProjectDefaultProviderModelSelection,
} from "~/modelSelection";
import {
  applyProviderInstanceSettings,
  deriveProviderInstanceEntries,
  isProviderInstancePickerReady,
  NO_PROVIDER_MODEL_SELECTION,
  shouldShowInstanceBadge,
  sortProviderInstanceEntries,
} from "~/providerInstances";
import { useEnvironmentProviders } from "~/state/environments";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "~/state/server";

import { HomeEffortPicker, homeEffort } from "./HomeEffortPicker";

const noSettings = Atom.make(null);

export function useHomeModel({
  environmentId,
  project,
  targetKey,
  busy,
  ko,
  guided,
}: {
  environmentId: EnvironmentId | null;
  project: EnvironmentProject | undefined;
  targetKey: string;
  busy: boolean;
  ko: boolean;
  guided: boolean;
}) {
  const providersByEnvironment = useEnvironmentProviders();
  const providers =
    (environmentId && providersByEnvironment.get(environmentId)) || EMPTY_SERVER_PROVIDERS;
  const server = useAtomValue(
    environmentId ? serverEnvironment.settingsValueAtom(environmentId) : noSettings,
  );
  const id = project?.id ?? null;
  const settings = useMergedSettings(
    resolveProjectSettings(server ?? DEFAULT_SERVER_SETTINGS, id, project).settings,
  );
  const entries = sortProviderInstanceEntries(
    applyProviderInstanceSettings(deriveProviderInstanceEntries(providers), settings, id),
  );
  const sticky = useComposerDraftStore((state) =>
    state.stickyActiveProvider
      ? state.stickyModelSelectionByProvider[state.stickyActiveProvider]
      : null,
  );
  const trigger = useRef<HTMLButtonElement>(null);
  const gt = useGT();
  const m = useMessages();
  // A home pick belongs to this destination only, never to another server's identically named agent.
  const [picks, setPicks] = useState<ReadonlyMap<string, ModelSelection>>(() => new Map());
  const [modePicks, setModePicks] = useState<ReadonlyMap<string, RuntimeMode>>(() => new Map());
  const [popup, setPopup] = useState<"models" | "effort" | "mode" | null>(null);
  const setOpen = (name: NonNullable<typeof popup>, open: boolean) =>
    setPopup((current) => (open ? name : current === name ? null : current));
  const pick = (next: ModelSelection) =>
    setPicks((current) => new Map(current).set(targetKey, next));
  const pickMode = (next: RuntimeMode) =>
    setModePicks((current) => new Map(current).set(targetKey, next));
  const picked = picks.get(targetKey);
  const preferred =
    settings.defaultModelSelection ??
    (sticky &&
    entries.some(
      (entry) => entry.instanceId === sticky.instanceId && isProviderInstancePickerReady(entry),
    )
      ? sticky
      : null) ??
    resolveProjectDefaultProviderModelSelection(providers, settings, id);
  const selection =
    picked ??
    (preferred ? resolveEffectiveDefaultModelSelection(settings, providers, preferred) : null);
  const { instanceId, model } = selection ?? NO_PROVIDER_MODEL_SELECTION;
  const options = getCustomModelOptionsByInstance(settings, providers, instanceId, model);
  const unavailable = ko
    ? "선택한 모델을 사용할 수 없어요. 다른 모델을 선택해 주세요."
    : "This model is unavailable. Choose another model.";
  const reason = (agent: typeof instanceId, slug: string) => {
    const entry = entries.find((candidate) => candidate.instanceId === agent);
    const option = options.get(agent)?.find((candidate) => candidate.slug === slug);
    if (!entry || !isProviderInstancePickerReady(entry) || !option || option.isUnavailable)
      return unavailable;
    if (
      guided &&
      (entry.snapshot.supportsTextGeneration === false ||
        entry.models.find((candidate) => candidate.slug === slug)?.supportsTextGeneration === false)
    ) {
      return ko
        ? "이 모델은 연구 인터뷰를 지원하지 않아요."
        : "This model does not support study interviews.";
    }
    return null;
  };
  const active = entries.find((candidate) => candidate.instanceId === instanceId);
  const resolvedMode = resolveCompatibleRuntimeMode(
    modePicks.get(targetKey) ?? settings.defaultRuntimeMode ?? DEFAULT_RUNTIME_MODE,
    active?.snapshot.supportedRuntimeModes,
  );
  const activeModeOption = resolvedMode.options.find(
    (option) => option.mode === resolvedMode.mode,
  ) ?? {
    mode: resolvedMode.mode,
    ...runtimeModeConfig[resolvedMode.mode],
  };
  const RuntimeModeIcon = activeModeOption.icon;
  const effortEntry =
    active && selection && !reason(instanceId, model) && homeEffort(active, selection)
      ? active
      : null;
  return {
    selection,
    runtimeMode: resolvedMode.mode,
    effort: guided && active && selection ? homeEffort(active, selection)?.explicit : undefined,
    reason,
    picker: environmentId && (
      <>
        <Tooltip>
          <Select
            open={popup === "mode" && !busy}
            onOpenChange={(open) => setOpen("mode", open)}
            value={resolvedMode.mode}
            onValueChange={(value) => {
              if (value) pickMode(value);
            }}
            disabled={busy}
          >
            <TooltipTrigger
              render={
                <ComposerSelectControl
                  size="sm"
                  aria-label={[gt("Runtime mode"), m(activeModeOption.label)].join(", ")}
                  showChevron={false}
                />
              }
            >
              <ComposerControlIcon
                icon={RuntimeModeIcon}
                size="sm"
                className={cn(resolvedMode.mode === "full-access" && "text-warning opacity-100")}
              />
              <SelectValue className="sr-only">{m(activeModeOption.label)}</SelectValue>
            </TooltipTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {resolvedMode.options.map((option) => (
                <RuntimeModeItem key={option.mode} mode={option.mode} option={option} />
              ))}
            </SelectPopup>
          </Select>
          <TooltipPopup side="top">
            {m(activeModeOption.label)}: {m(activeModeOption.description)}
          </TooltipPopup>
        </Tooltip>
        <ProviderModelPicker
          hierarchical
          open={popup === "models" && !busy}
          onOpenChange={(open) => setOpen("models", open)}
          key={targetKey}
          environmentId={environmentId}
          workspaceCwd={project?.workspaceRoot ?? null}
          activeInstanceId={instanceId}
          model={model}
          preserveSelectedModel
          lockedProvider={null}
          instanceEntries={entries}
          modelOptionsByInstance={options}
          isComposerOwned
          showChevron
          popupAlign="end"
          disabled={busy}
          anchor={effortEntry ? trigger : undefined}
          triggerClassName="h-8 max-w-44 px-2"
          triggerAriaLabel={[ko ? "모델 선택" : "Choose model", model].filter(Boolean).join(", ")}
          getModelDisabledReason={reason}
          onInstanceModelChange={(agent, slug) => {
            const next = pickModelSelection(selection, agent, slug, preferred);
            pick(next);
          }}
        />
        {effortEntry && selection && (
          <HomeEffortPicker
            key={targetKey + ":" + instanceId + ":" + model}
            entry={effortEntry}
            showBadge={shouldShowInstanceBadge(effortEntry, entries)}
            triggerRef={trigger}
            selection={selection}
            ko={ko}
            disabled={busy}
            onChange={pick}
            open={popup === "effort"}
            onOpenChange={(open) => setOpen("effort", open)}
            onModel={() => setPopup("models")}
          />
        )}
      </>
    ),
  };
}
