import { useId, useState } from "react";
import { useAtomValue } from "@effect/atom-react";
import { cn } from "~/lib/utils";
import { EllipsisIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "~/components/ui/menu";
import { useResearchLocale } from "../i18n";
import { draftFailed } from "../localDraft";
import { setupKey } from "./setupDraft";

function storageExclusions(ko: boolean) {
  return ko
    ? "SSH 장비 정보는 이 기기에 저장하지 않아요."
    : "SSH target details are excluded from device storage.";
}

export function DraftStorageNotice({
  scope,
  hasCommands,
  compact,
}: {
  scope: string;
  hasCommands?: boolean;
  compact?: boolean;
}) {
  const ko = useResearchLocale() === "ko";
  const failed = useAtomValue(draftFailed(setupKey(scope)));
  return (
    <>
      {failed && (
        <span
          role="alert"
          className={cn("text-sm", compact ? "text-destructive-foreground" : "text-destructive")}
        >
          {ko ? "설계 초안을 기기에 저장하지 못했어요." : "Could not save setup locally."}
        </span>
      )}
      {hasCommands ? (
        <span className="text-sm text-muted-foreground">{storageExclusions(ko)}</span>
      ) : !compact && !failed ? (
        <span className="text-sm text-muted-foreground">
          {ko ? "이 기기에 초안 저장됨" : "Draft saved on this device"}
        </span>
      ) : null}
    </>
  );
}

/** Only the save failure; the board keeps the storage note out of sight. */
export function DraftSaveFailure({ scope }: { scope: string }) {
  const ko = useResearchLocale() === "ko";
  const failed = useAtomValue(draftFailed(setupKey(scope)));
  return failed ? (
    <p role="alert" className="text-sm text-destructive">
      {ko ? "설계 초안을 기기에 저장하지 못했어요." : "Could not save setup locally."}
    </p>
  ) : null;
}

export function ClearDraftConfirm({
  busy,
  cancel,
  clear,
}: {
  busy: boolean;
  cancel: () => void;
  clear: () => void;
}) {
  const ko = useResearchLocale() === "ko";
  return (
    <>
      <span className="text-sm">{ko ? "이 초안을 지울까요?" : "Clear this draft?"}</span>
      <Button autoFocus type="button" size="compact" variant="ghost-muted" onClick={cancel}>
        {ko ? "취소" : "Cancel"}
      </Button>
      <Button
        type="button"
        variant="outline"
        size="compact"
        disabled={busy}
        onClick={() => {
          cancel();
          clear();
        }}
      >
        {ko ? "지우기 확인" : "Confirm clear"}
      </Button>
    </>
  );
}

export function SetupDraftStatus({
  scope,
  hasDraft,
  hasCommands,
  busy,
  clear,
  compact = false,
}: {
  scope: string;
  hasDraft: boolean;
  hasCommands: boolean;
  busy: boolean;
  clear: () => void;
  compact?: boolean;
}) {
  const ko = useResearchLocale() === "ko";
  const failedDraft = useAtomValue(draftFailed(setupKey(scope)));
  const [clearing, requestClear] = useState(false);
  const noticeId = useId();
  const showNotice = compact && hasCommands;
  if (!hasDraft && !failedDraft) return null;
  const more = ko ? "설계 더보기" : "More design actions";
  const label = ko ? "설계 초안 지우기" : "Clear setup draft";
  return (
    <div
      className={
        compact
          ? cn("flex flex-wrap items-center justify-end gap-1", clearing && "basis-full")
          : "flex flex-wrap items-center justify-between gap-2 border-t pt-2"
      }
    >
      {!compact && <DraftStorageNotice scope={scope} hasCommands={hasCommands} />}
      {clearing ? (
        <ClearDraftConfirm busy={busy} cancel={() => requestClear(false)} clear={clear} />
      ) : (
        <Menu>
          <MenuTrigger
            render={
              <Button
                type="button"
                variant="ghost-muted"
                size="icon-sm"
                disabled={busy}
                aria-label={more}
                title={more}
              />
            }
          >
            <EllipsisIcon aria-hidden />
          </MenuTrigger>
          <MenuPopup align="end" aria-describedby={showNotice ? noticeId : undefined}>
            {showNotice && (
              <>
                <p
                  id={noticeId}
                  lang={ko ? "ko" : "en"}
                  className="max-w-64 px-2 py-1.5 text-sm leading-relaxed text-balance text-muted-foreground [:lang(ko)]:break-keep"
                >
                  {storageExclusions(ko)}
                </p>
                <MenuSeparator />
              </>
            )}
            <MenuItem onClick={() => requestClear(true)}>{label}</MenuItem>
          </MenuPopup>
        </Menu>
      )}
    </div>
  );
}
