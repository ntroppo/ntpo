export { useSettingsRestore } from "./useSettingsRestore";
import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";
import { RestartContinuationSettings } from "./RestartContinuationSettings";
import { NotificationSettings } from "./NotificationSettings";
import { T, useGT, useMessages } from "gt-react";
import { Link } from "@tanstack/react-router";
import { useRef } from "react";
import {
  IDLE_COMPACTION_MODES,
  globalIdleCompaction,
  type SidebarProjectGroupingMode,
} from "@ntpo/contracts";
import {
  DEFAULT_UNIFIED_SETTINGS,
  type ChatVisualizationMode,
  type ResponseStreamingMode,
} from "@ntpo/contracts/settings";
import { AboutVersionTitle } from "./AboutVersionTitle";
import { OptionalWorkspaceModulesSection } from "./BetaSettingsPanel";
import { MobileAppSettingsRow } from "./MobileAppSettingsRow";
import { isElectron } from "../../env";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";
import { useSettingsScope } from "./SettingsScopeContext";
import { scopedIdleCompaction } from "./scopedSettings";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import {
  isProjectGroupingEnabled,
  projectGroupingModeFromToggle,
  readLastEnabledProjectGroupingMode,
  rememberEnabledProjectGroupingMode,
} from "./SettingsPanels.logic";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import { useTranslatedSearchableSetting } from "./useTranslatedSearchableSetting";
import { ScreenReaderAnnouncementsRow, ScreenReaderWindowTitleRow } from "./ActivitySettingsRows";
import { nativeLanguageName, SYSTEM_LANGUAGE } from "@ntpo/client-runtime/locales";
import { DEFAULT_LANGUAGE_SETTING, SUPPORTED_LOCALES } from "../../i18n/locales";
import { chooseAppLanguage, resetAppLanguage } from "../../i18n/runtime";
import { SnoozeSettingsSections } from "./SnoozeSettingsSections";
import { ShowBotThreadsSetting } from "./ShowBotThreadsSetting";
import { BackgroundActivitySettingsRow } from "./BackgroundActivitySettings";
import { PullRequestWatchSettings } from "./PullRequestWatchSettings";
import { ComposerSettingsSection } from "./ComposerSettingsSection";
import { DiffSettingsSection } from "./DiffSettingsSection";
import { AboutVersionSection } from "./AboutVersionSection";
import {
  CHAT_VISUALIZATION_MODE_DESCRIPTIONS,
  CHAT_VISUALIZATION_MODE_LABELS,
  RESPONSE_STREAMING_MODE_LABELS,
  RESPONSE_STREAMING_MODE_DESCRIPTIONS,
  TIMESTAMP_FORMAT_LABELS,
  QUIT_CONFIRMATION_MODE_LABELS,
  idleCompactionLabel,
} from "./generalSettingsMessages";

export function GeneralSettingsPanel() {
  const gt = useGT();
  const m = useMessages();
  const setting = useTranslatedSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const { targets } = useSettingsScope();
  const idleCompaction = scopedIdleCompaction(targets.length > 0 ? targets : [{ settings }]);
  const mixedResponseStreamingMode = useScopedSettingsMixed(["responseStreamingMode"]);
  const mixedChatVisualizationMode = useScopedSettingsMixed(["chatVisualizationMode"]);
  const lastEnabledProjectGroupingMode = useRef<SidebarProjectGroupingMode>(
    readLastEnabledProjectGroupingMode(),
  );
  const languageValue = SUPPORTED_LOCALES.includes(settings.language)
    ? settings.language
    : SYSTEM_LANGUAGE;

  return (
    <SettingsPageContainer>
      {isElectron ? (
        <SettingsSection id="about" title={gt("Updates")}>
          <AboutVersionSection />
        </SettingsSection>
      ) : null}
      <SettingsSection id="display" title={gt("Display")}>
        <SettingsRow
          {...setting("language")}
          description={<T>System default follows your browser or OS language.</T>}
          resetAction={
            settings.language !== DEFAULT_LANGUAGE_SETTING ? (
              <SettingResetButton label={gt("language")} onClick={() => void resetAppLanguage()} />
            ) : null
          }
          control={
            <Select
              value={languageValue}
              onValueChange={(value) => {
                if (value) void chooseAppLanguage(value);
              }}
            >
              <SelectTrigger variant="soft" aria-label={gt("Language")}>
                <SelectValue>
                  {languageValue === SYSTEM_LANGUAGE
                    ? m(TIMESTAMP_FORMAT_LABELS.locale)
                    : nativeLanguageName(languageValue)}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem hideIndicator value={SYSTEM_LANGUAGE}>
                  {m(TIMESTAMP_FORMAT_LABELS.locale)}
                </SelectItem>
                {SUPPORTED_LOCALES.map((locale) => (
                  <SelectItem hideIndicator key={locale} value={locale}>
                    {nativeLanguageName(locale)}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
        <SettingsRow
          {...setting("time-format")}
          description={<T>System default follows your browser or OS clock preference.</T>}
          resetAction={
            settings.timestampFormat !== DEFAULT_UNIFIED_SETTINGS.timestampFormat ? (
              <SettingResetButton
                label={gt("time format")}
                onClick={() =>
                  updateSettings({
                    timestampFormat: DEFAULT_UNIFIED_SETTINGS.timestampFormat,
                  })
                }
              />
            ) : null
          }
          control={
            <Select
              value={settings.timestampFormat}
              onValueChange={(value) => {
                if (value === "locale" || value === "12-hour" || value === "24-hour") {
                  updateSettings({ timestampFormat: value });
                }
              }}
            >
              <SelectTrigger variant="soft" aria-label={gt("Timestamp format")}>
                <SelectValue>{m(TIMESTAMP_FORMAT_LABELS[settings.timestampFormat])}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem hideIndicator value="locale">
                  {m(TIMESTAMP_FORMAT_LABELS.locale)}
                </SelectItem>
                <SelectItem hideIndicator value="12-hour">
                  {m(TIMESTAMP_FORMAT_LABELS["12-hour"])}
                </SelectItem>
                <SelectItem hideIndicator value="24-hour">
                  {m(TIMESTAMP_FORMAT_LABELS["24-hour"])}
                </SelectItem>
              </SelectPopup>
            </Select>
          }
        />
        <SettingsRow
          serverScoped
          settingKeys={["responseStreamingMode"]}
          {...setting("response-streaming")}
          description={m(RESPONSE_STREAMING_MODE_DESCRIPTIONS[settings.responseStreamingMode])}
          resetAction={
            settings.responseStreamingMode !== DEFAULT_UNIFIED_SETTINGS.responseStreamingMode ? (
              <SettingResetButton
                label={gt("response streaming")}
                onClick={() =>
                  updateSettings({
                    responseStreamingMode: DEFAULT_UNIFIED_SETTINGS.responseStreamingMode,
                  })
                }
              />
            ) : null
          }
          control={
            <Select
              value={mixedResponseStreamingMode ? null : settings.responseStreamingMode}
              onValueChange={(value) => {
                if (value === "turn" || value === "paragraph") {
                  updateSettings({ responseStreamingMode: value });
                }
              }}
            >
              <SelectTrigger variant="soft" aria-label={gt("Response streaming")}>
                <SelectValue>
                  {(value: ResponseStreamingMode | null) =>
                    value === null ? gt("Mixed") : m(RESPONSE_STREAMING_MODE_LABELS[value])
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem hideIndicator value="turn">
                  {m(RESPONSE_STREAMING_MODE_LABELS.turn)}
                </SelectItem>
                <SelectItem hideIndicator value="paragraph">
                  {m(RESPONSE_STREAMING_MODE_LABELS.paragraph)}
                </SelectItem>
              </SelectPopup>
            </Select>
          }
        />
        <SettingsRow
          serverScoped
          settingKeys={["chatVisualizationMode"]}
          {...setting("chat-visualization")}
          description={m(CHAT_VISUALIZATION_MODE_DESCRIPTIONS[settings.chatVisualizationMode])}
          resetAction={
            settings.chatVisualizationMode !== DEFAULT_UNIFIED_SETTINGS.chatVisualizationMode ? (
              <SettingResetButton
                label={gt("auto visualization")}
                onClick={() =>
                  updateSettings({
                    chatVisualizationMode: DEFAULT_UNIFIED_SETTINGS.chatVisualizationMode,
                  })
                }
              />
            ) : null
          }
          control={
            <Select
              value={mixedChatVisualizationMode ? null : settings.chatVisualizationMode}
              onValueChange={(value) => {
                if (value === "off" || value === "smart" || value === "report") {
                  updateSettings({ chatVisualizationMode: value });
                }
              }}
            >
              <SelectTrigger variant="soft" aria-label={gt("Auto visualization")}>
                <SelectValue>
                  {(value: ChatVisualizationMode | null) =>
                    value === null ? gt("Mixed") : m(CHAT_VISUALIZATION_MODE_LABELS[value])
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem hideIndicator value="off">
                  {m(CHAT_VISUALIZATION_MODE_LABELS.off)}
                </SelectItem>
                <SelectItem hideIndicator value="smart">
                  {m(CHAT_VISUALIZATION_MODE_LABELS.smart)}
                </SelectItem>
                <SelectItem hideIndicator value="report">
                  {m(CHAT_VISUALIZATION_MODE_LABELS.report)}
                </SelectItem>
              </SelectPopup>
            </Select>
          }
        />
      </SettingsSection>

      <SettingsSection id="behavior" title={gt("Notifications")}>
        <NotificationSettings />
        <SettingsRow
          {...setting("in-app-notifications")}
          description={
            <T>
              Show a toast when another thread finishes, fails, or needs input or approval while
              this app has focus.
            </T>
          }
          control={
            <Switch
              checked={settings.inAppNotificationsEnabled}
              onCheckedChange={(checked) => updateSettings({ inAppNotificationsEnabled: checked })}
              aria-label={gt("In-app notifications")}
            />
          }
        />
      </SettingsSection>

      <SettingsSection id="confirmations" title={gt("Confirmations")}>
        <SettingsRow
          {...setting("unpin-confirmation")}
          description={<T>Ask before unpinning a thread from the pinned section.</T>}
          resetAction={
            settings.confirmThreadUnpin !== DEFAULT_UNIFIED_SETTINGS.confirmThreadUnpin ? (
              <SettingResetButton
                label={gt("unpin confirmation")}
                onClick={() =>
                  updateSettings({
                    confirmThreadUnpin: DEFAULT_UNIFIED_SETTINGS.confirmThreadUnpin,
                  })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={settings.confirmThreadUnpin}
              onCheckedChange={(checked) =>
                updateSettings({ confirmThreadUnpin: Boolean(checked) })
              }
              aria-label={gt("Confirm thread unpinning")}
            />
          }
        />

        <SettingsRow
          {...setting("archive-confirmation")}
          description={
            <T>Require a second click on the inline archive action before a thread is archived.</T>
          }
          resetAction={
            settings.confirmThreadArchive !== DEFAULT_UNIFIED_SETTINGS.confirmThreadArchive ? (
              <SettingResetButton
                label={gt("archive confirmation")}
                onClick={() =>
                  updateSettings({
                    confirmThreadArchive: DEFAULT_UNIFIED_SETTINGS.confirmThreadArchive,
                  })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={settings.confirmThreadArchive}
              onCheckedChange={(checked) =>
                updateSettings({ confirmThreadArchive: Boolean(checked) })
              }
              aria-label={gt("Confirm thread archiving")}
            />
          }
        />

        <SettingsRow
          {...setting("delete-confirmation")}
          description={<T>Ask before deleting a thread and its chat history.</T>}
          resetAction={
            settings.confirmThreadDelete !== DEFAULT_UNIFIED_SETTINGS.confirmThreadDelete ? (
              <SettingResetButton
                label={gt("delete confirmation")}
                onClick={() =>
                  updateSettings({
                    confirmThreadDelete: DEFAULT_UNIFIED_SETTINGS.confirmThreadDelete,
                  })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={settings.confirmThreadDelete}
              onCheckedChange={(checked) =>
                updateSettings({ confirmThreadDelete: Boolean(checked) })
              }
              aria-label={gt("Confirm thread deletion")}
            />
          }
        />

        {isElectron ? (
          <SettingsRow
            {...setting("quit-confirmation")}
            description={<T>Hold mode also quits on two quick presses.</T>}
            resetAction={
              settings.confirmQuit !== DEFAULT_UNIFIED_SETTINGS.confirmQuit ? (
                <SettingResetButton
                  label={gt("quit shortcut behavior")}
                  onClick={() =>
                    updateSettings({ confirmQuit: DEFAULT_UNIFIED_SETTINGS.confirmQuit })
                  }
                />
              ) : null
            }
            control={
              <Select
                value={settings.confirmQuit}
                onValueChange={(value) => {
                  if (value === "direct" || value === "hold" || value === "double-click") {
                    updateSettings({ confirmQuit: value });
                  }
                }}
              >
                <SelectTrigger variant="soft" aria-label={gt("Quit shortcut behavior")}>
                  <SelectValue>
                    {m(QUIT_CONFIRMATION_MODE_LABELS[settings.confirmQuit])}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  {Object.entries(QUIT_CONFIRMATION_MODE_LABELS).map(([value, label]) => (
                    <SelectItem hideIndicator key={value} value={value}>
                      {m(label)}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            }
          />
        ) : null}
      </SettingsSection>
      <SettingsSection id="about-info" title={gt("About")}>
        {isElectron ? null : (
          <SettingsRow
            id={setting("app-version").id}
            title={<AboutVersionTitle />}
            description={gt("Current version of the application.")}
          />
        )}
        <MobileAppSettingsRow />
        <SettingsRow
          {...setting("open-source-licenses")}
          description={gt("Notices for dependencies, assets, and optional tools used by ntpo.")}
          control={
            <Button
              render={<Link to="/settings/open-source-licenses" />}
              size="sm"
              variant="outline"
            >
              {gt("View licenses")}
            </Button>
          }
        />
      </SettingsSection>
      <OptionalWorkspaceModulesSection />
      <SettingsSection id="organization" title={gt("Sidebar")}>
        <SettingsRow
          {...setting("sidebar-view")}
          description={gt(
            "Choose Projects view for per-project thread trees or Activity view for thread activity.",
          )}
          control={
            <Select
              value={settings.projectsSidebarEnabled ? "projects" : "activity"}
              onValueChange={(value) => {
                if (value === "projects" || value === "activity") {
                  updateSettings({ projectsSidebarEnabled: value === "projects" });
                }
              }}
            >
              <SelectTrigger variant="soft" aria-label={gt("Sidebar view")}>
                <SelectValue>
                  {settings.projectsSidebarEnabled ? gt("Projects") : gt("Activity")}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem value="projects">{gt("Projects")}</SelectItem>
                <SelectItem value="activity">{gt("Activity")}</SelectItem>
              </SelectPopup>
            </Select>
          }
        />
        <SettingsRow
          {...setting("project-grouping")}
          description={<T>Combine matching repositories across environments.</T>}
          resetAction={
            settings.sidebarProjectGroupingMode !==
            DEFAULT_UNIFIED_SETTINGS.sidebarProjectGroupingMode ? (
              <SettingResetButton
                label={gt("project grouping")}
                onClick={() =>
                  updateSettings({
                    sidebarProjectGroupingMode: DEFAULT_UNIFIED_SETTINGS.sidebarProjectGroupingMode,
                  })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={isProjectGroupingEnabled(settings.sidebarProjectGroupingMode)}
              onCheckedChange={(checked) => {
                if (!checked && settings.sidebarProjectGroupingMode !== "separate") {
                  lastEnabledProjectGroupingMode.current = settings.sidebarProjectGroupingMode;
                  rememberEnabledProjectGroupingMode(settings.sidebarProjectGroupingMode);
                }
                updateSettings({
                  sidebarProjectGroupingMode: projectGroupingModeFromToggle(
                    checked,
                    lastEnabledProjectGroupingMode.current,
                  ),
                });
              }}
              aria-label={gt("Project grouping")}
            />
          }
        />
        {isNtpoFeatureEnabled("inAppBot") ? <ShowBotThreadsSetting /> : null}
      </SettingsSection>

      <SnoozeSettingsSections />

      <SettingsSection id="thread-cleanup" title={gt("Thread cleanup")}>
        <SettingsRow
          serverScoped
          settingKeys={["idleCompaction", "compactIdleThreads"]}
          {...setting("compact-idle-threads")}
          description={gt(
            "When to compact an idle Claude thread over 200,000 tokens: after you return, just before its prompt cache expires, or never. Each Claude provider can override this.",
          )}
          resetAction={
            globalIdleCompaction(settings) !== globalIdleCompaction(DEFAULT_UNIFIED_SETTINGS) ? (
              <SettingResetButton
                label={gt("compact idle threads")}
                onClick={() =>
                  updateSettings({
                    idleCompaction: globalIdleCompaction(DEFAULT_UNIFIED_SETTINGS),
                  })
                }
              />
            ) : null
          }
          control={
            <Select
              value={idleCompaction.mixed ? null : globalIdleCompaction(settings)}
              onValueChange={(value) => {
                const mode = IDLE_COMPACTION_MODES.find((candidate) => candidate.value === value);
                if (mode) updateSettings({ idleCompaction: mode.value });
              }}
            >
              <SelectTrigger variant="soft" aria-label={gt("Compact idle threads")}>
                <SelectValue>
                  {(value: string | null) =>
                    value === null ? gt("Mixed") : m(idleCompactionLabel(value))
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {IDLE_COMPACTION_MODES.map((mode) => (
                  <SelectItem
                    hideIndicator
                    key={mode.value}
                    value={mode.value}

                    disabled={mode.value === "off" && !idleCompaction.neverAvailable}
                  >
                    {m(idleCompactionLabel(mode.value))}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
        <SettingsRow
          serverScoped
          settingKeys={["chatVisualizationMode"]}
          {...setting("chat-visualization")}
          description={m(CHAT_VISUALIZATION_MODE_DESCRIPTIONS[settings.chatVisualizationMode])}
          resetAction={
            settings.chatVisualizationMode !== DEFAULT_UNIFIED_SETTINGS.chatVisualizationMode ? (
              <SettingResetButton
                label={gt("auto visualization")}
                onClick={() =>
                  updateSettings({
                    chatVisualizationMode: DEFAULT_UNIFIED_SETTINGS.chatVisualizationMode,
                  })
                }
              />
            ) : null
          }
          control={
            <Select
              value={mixedChatVisualizationMode ? null : settings.chatVisualizationMode}
              onValueChange={(value) => {
                if (value === "off" || value === "smart" || value === "report") {
                  updateSettings({ chatVisualizationMode: value });
                }
              }}
            >
              <SelectTrigger variant="soft" aria-label={gt("Auto visualization")}>
                <SelectValue>
                  {(value: ChatVisualizationMode | null) =>
                    value === null ? gt("Mixed") : m(CHAT_VISUALIZATION_MODE_LABELS[value])
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem hideIndicator value="off">
                  {m(CHAT_VISUALIZATION_MODE_LABELS.off)}
                </SelectItem>
                <SelectItem hideIndicator value="smart">
                  {m(CHAT_VISUALIZATION_MODE_LABELS.smart)}
                </SelectItem>
                <SelectItem hideIndicator value="report">
                  {m(CHAT_VISUALIZATION_MODE_LABELS.report)}
                </SelectItem>
              </SelectPopup>
            </Select>
          }
        />
      </SettingsSection>

      <SettingsSection id="pull-request-watch" title={gt("Pull request watch")}>
        <PullRequestWatchSettings />
      </SettingsSection>

      <DiffSettingsSection />
      <ComposerSettingsSection />
      <SettingsSection id="activity" title={gt("Activity")}>
        <ScreenReaderAnnouncementsRow />
        <ScreenReaderWindowTitleRow />
      </SettingsSection>

      <SettingsSection id="updates" title={gt("Updates and background")}>
        <RestartContinuationSettings />

        <BackgroundActivitySettingsRow />
      </SettingsSection>
    </SettingsPageContainer>
  );
}
