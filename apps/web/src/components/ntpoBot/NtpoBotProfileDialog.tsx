import { BotPicture } from "./BotPicture";
import { useResearchLocale } from "~/research/i18n";
import { useGT } from "gt-react";
import { botProfileChanges, type BotProfileValues } from "@ntpo/client-runtime/state/channels";
import {
  useId,
  useRef,
  useState,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
} from "react";

import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { NtpoBotColorField } from "./NtpoBotColorField";

export type NtpoBotProfileChanges = Partial<BotProfileValues>;

const NAME_MAX = 64;
const AVATAR_MAX = 16;
const PURPOSE_MAX = 4000;

/** Name, avatar and purpose of a ntpo bot; `onSubmit` resolves to an error to show, or null. */
export function NtpoBotProfileDialog(props: {
  readonly initial: BotProfileValues;
  readonly photoKey?: string;
  /** A name typed elsewhere to start from; changes are still those from `initial`. */
  readonly draftName?: string | undefined;
  readonly canSubmit: boolean;
  /** Why Save is off while `canSubmit` is false, shown beside it. */
  readonly unavailableReason?: string | undefined;
  readonly onSubmit: (changes: NtpoBotProfileChanges) => Promise<string | null>;
  readonly onClose: () => void;
  /** More fields after the profile, such as a member's model. */
  readonly children?: ReactNode;
  /** One of those fields changed, so a save goes through with no profile change. */
  readonly extraChanged?: boolean;
  /** The target server stores a member's color; absent or false hides the swatches. */
  readonly colorEditable?: boolean;
  readonly instructionsEditable?: boolean;
  readonly finalFocus?: ComponentProps<typeof DialogPopup>["finalFocus"];
}) {
  const gt = useGT();
  const ko = useResearchLocale() === "ko";
  const [name, setName] = useState(props.draftName ?? props.initial.name);
  const [avatar, setAvatar] = useState(props.initial.avatar ?? "");
  const [purpose, setPurpose] = useState(props.initial.purpose);
  const [instructions, setInstructions] = useState(props.initial.instructions ?? "");
  const [color, setColor] = useState<string | null>(props.initial.color ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blankName = name.trim() === "";
  // A missing name is pointed out once the person leaves the field or saves, not while they start.
  const [nameChecked, setNameChecked] = useState(false);
  const [nameEdited, setNameEdited] = useState(false);
  const nameMissing = blankName && nameChecked;
  const nameRef = useRef<HTMLInputElement>(null);
  const reasonId = useId();
  const alertId = useId();
  const blocked = !busy && !props.canSubmit && props.unavailableReason !== undefined;
  // A failed save that already says why stands in for the line beside Save.
  const alertSaysWhy = blocked && error === props.unavailableReason;
  const unavailable = blocked && !alertSaysWhy ? props.unavailableReason : undefined;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !props.canSubmit) return;
    if (blankName) {
      setNameChecked(true);
      nameRef.current?.focus();
      return;
    }
    const changes = botProfileChanges("edit", props.initial, {
      name,
      avatar,
      purpose,
      ...(props.instructionsEditable === true ? { instructions } : {}),
      // Without the swatches the form never carries a color, so an old server gets no key.
      ...(props.colorEditable === true ? { color } : {}),
    });
    if (Object.keys(changes).length === 0 && props.extraChanged !== true) return props.onClose();
    setBusy(true);
    setError(null);
    const failure = await props.onSubmit(changes);
    setBusy(false);
    if (failure === null) props.onClose();
    else setError(failure);
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) props.onClose();
      }}
    >
      <DialogPopup
        showCloseButton={!busy}
        {...(props.finalFocus === undefined ? {} : { finalFocus: props.finalFocus })}
      >
        <form className="contents" onSubmit={(event) => void submit(event)}>
          <DialogHeader>
            <DialogTitle>{ko ? "봇 프로필 편집" : gt("Edit bot")}</DialogTitle>
            <DialogDescription>
              {ko
                ? "이름과 역할 등 저장한 설정은 다음 대화부터 적용돼요."
                : gt("Changes reach the bot when it starts its next conversation session.")}
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <label className="grid gap-1.5 text-sm">
              {ko ? "봇 이름" : "Name"}
              <Input
                ref={nameRef}
                value={name}
                maxLength={NAME_MAX}
                disabled={busy}
                aria-invalid={nameMissing}
                // Leaving a name the person never typed in is not a mistake yet.
                onBlur={() => {
                  if (nameEdited) setNameChecked(true);
                }}
                onChange={(event) => {
                  setNameEdited(true);
                  setName(event.target.value);
                }}
              />
            </label>
            <label className="grid gap-1.5 text-sm">
              {ko ? "프로필 이모지" : "Avatar"}
              <Input
                value={avatar}
                maxLength={AVATAR_MAX}
                disabled={busy}
                placeholder={
                  ko
                    ? "비워 두면 기본 그림을 사용해요"
                    : gt("An emoji, or empty for the default face")
                }
                onChange={(event) => setAvatar(event.target.value)}
              />
            </label>
            {props.photoKey && <BotPicture key={props.photoKey} photoKey={props.photoKey} />}
            {props.colorEditable === true ? (
              <NtpoBotColorField value={color} onChange={setColor} disabled={busy} />
            ) : null}
            <label className="grid gap-1.5 text-sm">
              {ko ? "역할" : "Purpose"}
              <Textarea
                value={purpose}
                maxLength={PURPOSE_MAX}
                disabled={busy}
                placeholder={
                  ko
                    ? "이 봇이 어떤 일을 도와주면 좋을까요?"
                    : gt("What should this bot help with?")
                }
                onChange={(event) => setPurpose(event.target.value)}
              />
            </label>
            {props.instructionsEditable === true ? (
              <label className="grid gap-1.5 text-sm">
                {ko ? "지침" : "Instructions"}
                <Textarea
                  value={instructions}
                  maxLength={16 * 1024}
                  disabled={busy}
                  rows={4}
                  placeholder={
                    ko
                      ? "이 봇이 대화할 때마다 지킬 지침을 적어 주세요."
                      : gt("What should this bot do every time?")
                  }
                  onChange={(event) => setInstructions(event.target.value)}
                />
              </label>
            ) : null}
            {props.children}
            {nameMissing ? (
              <p className="text-sm text-muted-foreground">
                {ko ? "봇 이름을 입력해 주세요." : gt("The bot needs a name.")}
              </p>
            ) : null}
            {error ? (
              <p
                role="alert"
                id={alertSaysWhy ? alertId : undefined}
                className="text-sm text-destructive-foreground"
              >
                {error}
              </p>
            ) : null}
          </DialogPanel>
          <DialogFooter>
            {unavailable === undefined ? null : (
              <p id={reasonId} className="text-sm text-muted-foreground sm:me-auto sm:self-center">
                {unavailable}
              </p>
            )}
            <Button
              type="button"
              size="compact"
              variant="ghost-muted"
              disabled={busy}
              onClick={props.onClose}
            >
              {ko ? "취소" : gt("Cancel")}
            </Button>
            <Button
              type="submit"
              size="compact"
              variant="outline"
              disabled={busy || !props.canSubmit}
              aria-describedby={
                unavailable !== undefined ? reasonId : alertSaysWhy ? alertId : undefined
              }
            >
              {busy ? (ko ? "저장 중…" : gt("Saving…")) : ko ? "저장" : gt("Save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
