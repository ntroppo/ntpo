import { useGT } from "gt-react";
import type { EnvironmentId } from "@ntpo/contracts";
import { ntpoBotAlertMode, type NtpoBotAlertMode } from "@ntpo/contracts/channel-bot-attention";
import { useState } from "react";
import { useResearchLocale } from "~/research/i18n";
import {
  refreshStudyAlertPermission,
  setStudyAlertDeviceChoice,
  useStudyAlertDeviceChoice,
} from "../ntpoBot/studyAlerts";
import { useEnvironments } from "../../state/environments";
import { useNtpoBotModel } from "../ntpoBot/useNtpoBotModel";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { useOptionalSettingsScope } from "./SettingsScopeContext";
import { SettingsRow, SettingsSection } from "./settingsLayout";

export function NtpoBotAlertSettings() {
  const gt = useGT();
  const computers = useEnvironments().environments.filter(
    (computer) =>
      computer.connection.phase === "connected" &&
      computer.serverConfig?.environment.capabilities.ntpoBotAttention === true,
  );
  if (computers.length === 0) return null;
  return (
    <SettingsSection id="ntpo-bot-alerts" title={gt("Bot alerts")}>
      <ResearchAlertPreference />
      {computers.map((computer) => (
        <NtpoBotAlertRow
          key={computer.environmentId}
          environmentId={computer.environmentId}
          label={computer.label}
          supportsResultsOnly={
            computer.serverConfig?.environment.capabilities.ntpoBotResultsOnly === true
          }
        />
      ))}
    </SettingsSection>
  );
}

function NtpoBotAlertRow({
  environmentId,
  label,
  supportsResultsOnly,
}: {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly supportsResultsOnly: boolean;
}) {
  const ko = useResearchLocale() === "ko";
  const { settings, allowed, save } = useNtpoBotModel(environmentId);
  const [failure, setFailure] = useState<NtpoBotAlertMode | null>(null);
  const mode = ntpoBotAlertMode(settings.ntpoBotAlerts, settings.ntpoBotResultsOnly);
  const needs = mode === "needs_you" || mode === "needs_you_and_results";
  const results = mode === "results" || mode === "needs_you_and_results";
  const change = async (action: boolean, outcome: boolean) => {
    if (!allowed) return;
    const next = action
      ? outcome
        ? "needs_you_and_results"
        : "needs_you"
      : outcome
        ? "results"
        : "off";
    if (next === "results" && !supportsResultsOnly) {
      setFailure(next);
      return;
    }
    setFailure(null);
    const saved = await save({
      ntpoBotAlerts: next === "results" ? "off" : next,
      ...(supportsResultsOnly ? { ntpoBotResultsOnly: next === "results" } : {}),
    }).catch(() => false);
    if (!saved) setFailure(next);
  };
  return (
    <fieldset className="min-w-0 px-3 py-2 sm:px-4">
      <legend className="float-left w-full pb-1 text-detail wrap-anywhere text-muted-foreground">
        {ko ? label + "에서 받을 알림" : "Alerts from " + label}
      </legend>
      <label className="clear-both flex min-h-10 cursor-pointer items-center justify-between gap-3 text-sm">
        {ko ? "내 확인이 필요할 때" : "When you need to act"}
        <Switch
          checked={needs}
          disabled={!allowed}
          onCheckedChange={(next) => void change(next, results)}
        />
      </label>
      <label className="flex min-h-10 cursor-pointer items-center justify-between gap-3 text-sm">
        {ko ? "결과가 나왔을 때" : "When results are ready"}
        <Switch
          checked={results}
          disabled={!allowed}
          onCheckedChange={(next) => void change(needs, next)}
        />
      </label>
      {failure && (
        <p role="alert" className="py-1 text-detail text-destructive-foreground">
          {failure === "results"
            ? ko
              ? "결과만 받도록 저장하지 못했어요. 연결된 기기의 ntpo 버전을 확인해 주세요."
              : "Could not save results only. Check the ntpo version on this computer."
            : ko
              ? "봇 알림 설정을 저장하지 못했어요."
              : "Could not save bot alerts."}
        </p>
      )}
    </fieldset>
  );
}

function ResearchAlertPreference() {
  const ko = useResearchLocale() === "ko";
  const scope = useOptionalSettingsScope()?.scope.kind;
  const title = ko ? "이 기기에서 연구 알림 받기" : "Research alerts on this device";
  const { choice, mixed, previous } = useStudyAlertDeviceChoice();
  const [failed, setFailed] = useState(false);
  const [permission, setPermission] = useState<string | null>(null);
  const selected = [
    previous.includes("result") && (ko ? "완료·실패" : "completed and failed runs"),
    previous.includes("approval") && (ko ? "승인·질문" : "approvals and questions"),
    previous.includes("review") && (ko ? "결과 검토" : "review requests"),
  ]
    .filter(Boolean)
    .join(", ");
  const change = (next: typeof choice) => setFailed(!setStudyAlertDeviceChoice(next));
  return (
    <SettingsRow
      devicePreference
      className="[&>div:first-child]:grid [&>div:first-child]:grid-cols-[minmax(0,1fr)_auto] [&>div:first-child]:items-center"
      title={title}
      description={
        choice === "previous"
          ? ko
            ? selected + " 알림만 포함해요."
            : "Keeping your selection of " + selected + "."
          : undefined
      }
      status={
        failed ? (
          <p role="alert">
            {ko ? "이 기기에 저장하지 못했어요." : "Could not save the setting on this device."}
          </p>
        ) : (
          permission
        )
      }
      control={
        <Switch
          aria-label={title}
          checked={choice !== "off"}
          onCheckedChange={(checked) => change(checked ? "on" : "off")}
        />
      }
    >
      {mixed && (
        <Button
          size="sm"
          variant="ghost-muted"
          disabled={scope === "project" || scope === "checkout"}
          onClick={() => change(choice === "previous" ? "on" : "previous")}
        >
          {choice === "previous"
            ? ko
              ? "모든 연구 알림 받기"
              : "Include all study alerts"
            : ko
              ? "기존 선택으로 복원"
              : "Restore previous selection"}
        </Button>
      )}
      {typeof Notification !== "undefined" && Notification.permission !== "granted" && (
        <Button
          variant="outline"
          disabled={scope === "project" || scope === "checkout"}
          size="sm"
          onClick={() => {
            void Notification.requestPermission().then(
              (result) => {
                refreshStudyAlertPermission();
                setPermission(
                  result === "granted"
                    ? ko
                      ? "알림을 허용했어요."
                      : "Notifications allowed."
                    : ko
                      ? "브라우저나 시스템 설정에서 알림을 허용해 주세요."
                      : "Allow notifications in your browser or system settings.",
                );
              },
              () =>
                setPermission(
                  ko
                    ? "이 브라우저에서 알림을 사용할 수 없어요."
                    : "Notifications are unavailable in this browser.",
                ),
            );
          }}
        >
          {ko ? "알림 허용" : "Allow notifications"}
        </Button>
      )}
    </SettingsRow>
  );
}
