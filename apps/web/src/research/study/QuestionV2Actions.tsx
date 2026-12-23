import { useId, useRef } from "react";
import { EllipsisIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { cn } from "~/lib/utils";
import { useResearchLocale, useResearchText } from "../i18n";

export function QuestionV2Actions({
  inline,
  plan,
  run,
  held,
  pending,
  canAnswer,
  editor,
  freeText,
  onEdit,
  onChange,
  onDecision,
  onConfirm,
  onRequest,
}: {
  inline: boolean;
  plan: boolean;
  run: boolean;
  held: boolean;
  pending: boolean;
  canAnswer: boolean;
  editor: string | null;
  freeText: string;
  onEdit: (id: string | null) => void;
  onChange: (value: string) => void;
  onDecision: (action: "hold" | "decline") => void;
  onConfirm: () => void;
  onRequest: (value: string) => void;
}) {
  const text = useResearchText();
  const ko = useResearchLocale() === "ko";
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const editing = plan && editor !== null;
  const disabled = pending || !canAnswer;
  const more = ko ? "승인 더보기" : "More approval actions";
  const cancel = () => {
    if (pending) return;
    onEdit(null);
    trigger.current?.focus();
  };
  return (
    <>
      <div
        className={cn(
          "flex flex-wrap items-center justify-end gap-2",
          inline && !editing && "sticky bottom-0 bg-background py-2",
        )}
      >
        {plan ? (
          <>
            <Menu>
              <MenuTrigger
                disabled={disabled}
                render={
                  <Button size="icon-xl" variant="ghost-muted" aria-label={more} title={more} />
                }
              >
                <EllipsisIcon aria-hidden />
              </MenuTrigger>
              <MenuPopup align="start">
                <MenuItem
                  density="touch"
                  data-testid="v2-hold"
                  aria-keyshortcuts="H"
                  disabled={disabled || held}
                  onClick={() => onDecision("hold")}
                >
                  {text.hold}
                </MenuItem>
                <MenuItem
                  density="touch"
                  data-testid="v2-decline"
                  variant="destructive"
                  disabled={disabled}
                  onClick={() => onDecision("decline")}
                >
                  {text.studyDecline}
                </MenuItem>
              </MenuPopup>
            </Menu>
            <Button
              ref={trigger}
              size="xl"
              variant="outline"
              aria-expanded={editing}
              aria-controls={editing ? id : undefined}
              disabled={disabled}
              onClick={() => (editing ? field.current?.focus() : onEdit(id))}
            >
              {ko ? "수정 요청" : "Request changes"}
            </Button>
          </>
        ) : (
          <>
            <Button
              size="lg"
              variant="ghost"
              data-testid="v2-hold"
              aria-keyshortcuts="H"
              aria-disabled={disabled || held}
              onClick={() => onDecision("hold")}
            >
              {text.hold}
            </Button>
            <Button
              size="lg"
              variant="outline"
              data-testid="v2-decline"
              aria-disabled={disabled}
              onClick={() => onDecision("decline")}
            >
              {text.studyDecline}
            </Button>
          </>
        )}
        <Button
          size={plan ? "xl" : "lg"}
          data-testid="v2-confirm"
          aria-keyshortcuts="Enter"
          disabled={plan && (disabled || editing)}
          aria-disabled={disabled || editing}
          onClick={onConfirm}
        >
          {run ? (ko ? "실행 승인" : "Approve run") : text.confirmChoice}
        </Button>
      </div>
      {(!plan || editing) && (
        <form
          id={id}
          className="grid min-w-0 items-center justify-items-end gap-2 @sm/question:grid-cols-[minmax(0,1fr)_auto]"
          onSubmit={(event) => {
            event.preventDefault();
            if (!disabled && freeText.trim() !== "") onRequest(freeText.trim());
          }}
          onKeyDown={(event) => {
            if (!plan) return;
            if (event.nativeEvent.isComposing || event.keyCode === 229) {
              if (event.key === "Enter") event.preventDefault();
              return;
            }
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              cancel();
            }
          }}
        >
          <Input
            ref={field}
            autoFocus={editor === id}
            size="lg"
            truncate
            aria-label={text.studyFreeTextLabel}
            placeholder={ko ? "측정 횟수를 5회로 바꿔 주세요" : "Measure five times"}
            disabled={pending || (plan && !canAnswer)}
            value={freeText}
            onChange={(event) => onChange(event.target.value)}
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            {plan && (
              <Button type="button" size="lg" variant="ghost" disabled={pending} onClick={cancel}>
                {ko ? "취소" : "Cancel"}
              </Button>
            )}
            <Button
              type="submit"
              size="lg"
              variant={plan ? "default" : "outline"}
              data-testid="v2-free-text-submit"
              disabled={plan && (disabled || freeText.trim() === "")}
              aria-disabled={disabled || freeText.trim() === ""}
            >
              {plan ? (ko ? "요청 보내기" : "Send request") : text.studyFreeTextSubmit}
            </Button>
          </div>
        </form>
      )}
    </>
  );
}
