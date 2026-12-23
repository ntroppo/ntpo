import * as Schema from "effect/Schema";
import { ClientSettingsPatch, ServerSettingsPatch } from "./settings.ts";

// Deliberately closed. Adding a new setting in the app must not publish it to another device.
const c = ClientSettingsPatch.fields;
const s = ServerSettingsPatch.fields;
export const PersonalPreferences = Schema.Struct({
  language: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_-]{1,32}$/u))),
  chatWidth: c.chatWidth,
  appearanceContrast: c.appearanceContrast,
  panelAnimationDurationMs: c.panelAnimationDurationMs,
  fontSizeInterface: c.fontSizeInterface,
  fontSizePrompt: c.fontSizePrompt,
  fontSizeCode: c.fontSizeCode,
  fontSizeTerminal: c.fontSizeTerminal,
  composerCollapseOnScroll: c.composerCollapseOnScroll,
  composerRichTextEnabled: c.composerRichTextEnabled,
  sendShortcut: c.sendShortcut,
  followUpBehavior: c.followUpBehavior,
  showSkillsInSlashMenu: c.showSkillsInSlashMenu,
  sidebarProjectGroupingMode: c.sidebarProjectGroupingMode,
  sidebarProjectSortOrder: c.sidebarProjectSortOrder,
  sidebarThreadSortOrder: c.sidebarThreadSortOrder,
  sidebarThreadPreviewCount: c.sidebarThreadPreviewCount,
  timestampFormat: c.timestampFormat,
  wordWrap: c.wordWrap,
  mathRenderingEnabled: c.mathRenderingEnabled,
  diffLayout: c.diffLayout,
  diffIgnoreWhitespace: c.diffIgnoreWhitespace,
  newWorktreesStartFromOrigin: s.newWorktreesStartFromOrigin,
  sidebarAutoSettleOnMerge: s.sidebarAutoSettleOnMerge,
  sidebarAutoSettleAfterDays: s.sidebarAutoSettleAfterDays,
  sidebarAutoSettleKeepPullRequests: s.sidebarAutoSettleKeepPullRequests,
});
export type PersonalPreferences = typeof PersonalPreferences.Type;
export const PersonalAlias = Schema.String.check(
  Schema.isPattern(/^[\p{L}\p{N}_][\p{L}\p{N}_.-]{0,127}$/u),
);
const aliases = Schema.Array(PersonalAlias).check(Schema.isMaxLength(512));
const id = Schema.String.check(Schema.isUUID());
const label = Schema.String.check(Schema.isPattern(/^[\p{L}\p{N}_. ()-]{1,64}$/u));
const device = Schema.Struct({ id, label, code: Schema.String, expiresAt: Schema.Number });
export const PersonalSnapshot = Schema.Struct({
  group: id,
  revision: Schema.Number,
  aliases,
  settings: PersonalPreferences,
});
export type PersonalSnapshot = typeof PersonalSnapshot.Type;

export const PersonalSyncInput = Schema.Union([
  Schema.Struct({ action: Schema.Literal("status") }),
  Schema.Struct({ action: Schema.Literal("start"), aliases, settings: PersonalPreferences }),
  Schema.Struct({ action: Schema.Literal("request"), label }),
  Schema.Struct({ action: Schema.Literal("leave") }),
  Schema.Struct({ action: Schema.Literal("stop"), group: id }),
  Schema.Struct({ action: Schema.Literals(["approve", "remove"]), group: id, id }),
  Schema.Struct({
    action: Schema.Literal("exchange"),
    group: id,
    revision: Schema.Number,
    add: aliases,
    remove: aliases,
    settings: PersonalPreferences,
  }),
]);
export type PersonalSyncInput = typeof PersonalSyncInput.Type;
export const PersonalSyncResult = Schema.Union([
  Schema.Struct({ state: Schema.Literals(["off", "unlinked", "denied", "unavailable"]) }),
  Schema.Struct({
    state: Schema.Literal("pending"),
    code: Schema.String,
    expiresAt: Schema.Number,
  }),
  Schema.Struct({
    state: Schema.Literal("linked"),
    snapshot: PersonalSnapshot,
    applied: Schema.Boolean,
    devices: Schema.optionalKey(Schema.Array(device)),
  }),
]);
export type PersonalSyncResult = typeof PersonalSyncResult.Type;
