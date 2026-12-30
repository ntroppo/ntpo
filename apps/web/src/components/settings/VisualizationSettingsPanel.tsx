import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import type { ChatVisualizationMode } from "@ntpo/contracts/settings";
import { msg, useGT, useMessages } from "gt-react";
import { useId } from "react";

import { CheckIcon } from "~/components/solar";
import { cn } from "~/lib/utils";
import { useResearchLocale } from "~/research/i18n";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";
import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";
import { VisualizationExample } from "./VisualizationExample";

const MODES: ReadonlyArray<{
  readonly value: ChatVisualizationMode;
  readonly label: string;
  readonly description: string;
}> = [
  {
    value: "off",
    label: msg("Off", { $context: "Agents add no charts or diagrams to answers" }),
    description: msg("Answers with text and tables only."),
  },
  {
    value: "smart",
    label: msg("When useful"),
    description: msg(
      "Shows comparisons and flows as charts, and answers simple questions in text.",
    ),
  },
  {
    value: "report",
    label: msg("Report style"),
    description: msg(
      "Answers questions about experiments and analyses with key numbers, charts, then a conclusion.",
    ),
  },
];

export function VisualizationSettingsPanel() {
  const gt = useGT();
  const m = useMessages();
  const ko = useResearchLocale() === "ko";
  const id = useId();
  const row = useTranslatedSearchableSetting()("chat-visualization");
  const mode = useScopedSettings((settings) => settings.chatVisualizationMode);
  const mixed = useScopedSettingsMixed(["chatVisualizationMode"]);
  const update = useUpdateScopedSettings();
  return (
    <SettingsPageContainer>
      <SettingsSection hideTitle variant="plain" title={gt("Visualization")}>
        <SettingsRow
          serverScoped
          settingKeys={["chatVisualizationMode"]}
          {...row}
          status={mixed ? gt("Mixed") : undefined}
        >
          <div className="@container/visualization pt-3 pb-2 break-keep">
            <p className="mb-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              {gt("If you ask")}
              <span className="rounded-lg bg-muted px-3 py-1.5 text-foreground">
                {ko ? "모델 A랑 B 중에 뭐가 더 나아?" : "Which is better, model A or B?"}
              </span>
            </p>
            <RadioGroup
              aria-label={row.title}
              value={mixed ? null : mode}
              onValueChange={(value: ChatVisualizationMode | null) => {
                if (value !== null) update({ chatVisualizationMode: value });
              }}
              className="grid gap-3 @min-[42rem]/visualization:grid-cols-3"
            >
              {MODES.map((option) => {
                const selected = !mixed && option.value === mode;
                return (
                  <Radio.Root
                    key={option.value}
                    value={option.value}
                    render={<div />}
                    aria-labelledby={`${id}-${option.value}`}
                    aria-describedby={`${id}-${option.value}-description`}
                    className={cn(
                      "row-span-2 grid min-w-0 cursor-pointer grid-rows-subgrid rounded-lg border bg-card p-3 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                      selected
                        ? "border-info ring-1 ring-info ring-inset"
                        : "border-border hover:border-input",
                    )}
                  >
                    <div
                      aria-hidden
                      className="rounded-md bg-background p-3 text-xs leading-relaxed text-foreground"
                    >
                      <VisualizationExample mode={option.value} ko={ko} />
                    </div>
                    <div className="space-y-0.5">
                      <div className="flex min-h-5 items-center justify-between gap-2">
                        <span id={`${id}-${option.value}`} className="text-sm font-medium">
                          {m(option.label)}
                        </span>
                        {selected && <CheckIcon className="size-4 shrink-0 text-info" />}
                      </div>
                      <p
                        id={`${id}-${option.value}-description`}
                        className="text-pretty text-xs leading-normal text-muted-foreground"
                      >
                        {m(option.description)}
                      </p>
                    </div>
                  </Radio.Root>
                );
              })}
            </RadioGroup>
          </div>
        </SettingsRow>
      </SettingsSection>
    </SettingsPageContainer>
  );
}
